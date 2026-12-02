import { Body, Controller, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { createUserSchema, OWNER_ROLE_KEY, setUserPasswordSchema, updateUserSchema } from '@zatca/shared';
import { AuthService } from '../auth/auth.service.js';
import type { TenantAuth } from '../auth/auth.types.js';
import { RequirePermissions, Tenant } from '../auth/decorators.js';
import { SessionService } from '../auth/session.service.js';
import { AuditService } from '../common/audit.service.js';
import { DatabaseService } from '../common/database.service.js';
import { badRequest, conflict, forbidden, notFound } from '../common/errors.js';
import { parse, parseId } from '../common/validate.js';
import { hashPassword } from '../auth/password.js';

/** Fields a user listing may expose. The password hash and lock counters never leave the API. */
const USER_SELECT = {
  id: true,
  name: true,
  username: true,
  email: true,
  phone: true,
  status: true,
  lastLoginAt: true,
  createdAt: true,
  role: { select: { id: true, key: true, nameAr: true, nameEn: true } },
  branches: { select: { branch: { select: { id: true, nameAr: true, nameEn: true } } } },
} as const;

type UserRow = {
  branches: { branch: { id: string; nameAr: string; nameEn: string } }[];
} & Record<string, unknown>;

const shape = ({ branches, ...user }: UserRow) => ({ ...user, branches: branches.map((b) => b.branch) });

@Controller('company/users')
@RequirePermissions('users.manage')
export class UsersController {
  constructor(
    private readonly db: DatabaseService,
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  async list(@Tenant() auth: TenantAuth) {
    const users = await this.db.tenant(auth.tenantId).user.findMany({ orderBy: { createdAt: 'asc' }, select: USER_SELECT });
    return users.map(shape);
  }

  /** Choices for the user form: a user manager needs the roles and branches without settings.manage. */
  @Get('options')
  async options(@Tenant() auth: TenantAuth) {
    const db = this.db.tenant(auth.tenantId);
    const [roles, branches] = await Promise.all([
      db.role.findMany({ orderBy: { createdAt: 'asc' }, select: { id: true, key: true, nameAr: true, nameEn: true } }),
      db.branch.findMany({
        where: { isActive: true },
        orderBy: { createdAt: 'asc' },
        select: { id: true, nameAr: true, nameEn: true },
      }),
    ]);
    return { roles, branches };
  }

  @Get(':id')
  async get(@Param('id') id: string, @Tenant() auth: TenantAuth) {
    const user = await this.db.tenant(auth.tenantId).user.findFirst({ where: { id: parseId(id) }, select: USER_SELECT });
    if (!user) throw notFound();
    return shape(user);
  }

  /** Creates the user with the password the manager chose; the user can change it from their account. */
  @Post()
  async create(@Body() body: unknown, @Tenant() auth: TenantAuth) {
    const input = parse(createUserSchema, body);
    const db = this.db.tenant(auth.tenantId);
    const role = await this.requireRole(auth, input.roleId);
    const branchIds = role.key === OWNER_ROLE_KEY ? [] : await this.requireBranches(auth, input.branchIds);

    await this.ensureUnique(input.username, input.email);
    const passwordHash = await hashPassword(input.password);

    const user = await db.user.create({
      data: {
        tenantId: auth.tenantId,
        roleId: role.id,
        name: input.name,
        username: input.username,
        email: input.email ?? null,
        phone: input.phone ?? null,
        passwordHash,
        status: 'ACTIVE',
        branches: { create: branchIds.map((branchId) => ({ tenantId: auth.tenantId, branchId })) },
      },
    });
    await this.log(auth, 'user.created', user.id, { roleId: role.id, branchIds });
    return { id: user.id };
  }

  @Put(':id')
  @HttpCode(204)
  async update(@Param('id') id: string, @Body() body: unknown, @Tenant() auth: TenantAuth) {
    const userId = parseId(id);
    const input = parse(updateUserSchema, body);
    const db = this.db.tenant(auth.tenantId);
    const existing = await db.user.findFirst({ where: { id: userId }, include: { role: true } });
    if (!existing) throw notFound();

    const role = await this.requireRole(auth, input.roleId);
    const branchIds = role.key === OWNER_ROLE_KEY ? [] : await this.requireBranches(auth, input.branchIds);
    const disabling = input.status === 'DISABLED' && existing.status !== 'DISABLED';

    if (userId === auth.userId && (role.id !== existing.roleId || disabling)) {
      throw forbidden('user.selfLockout');
    }
    const losesOwner = existing.role?.key === OWNER_ROLE_KEY && (role.key !== OWNER_ROLE_KEY || input.status === 'DISABLED');
    if (losesOwner) {
      const otherOwners = await db.user.count({
        where: { id: { not: userId }, status: 'ACTIVE', role: { key: OWNER_ROLE_KEY } },
      });
      if (otherOwners === 0) throw conflict('user.lastOwner');
    }
    const status = input.status;
    if (input.email && input.email !== existing.email) await this.ensureUnique(null, input.email);

    await db.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { name: input.name, email: input.email ?? null, phone: input.phone ?? null, roleId: role.id, status },
      });
      await tx.userBranch.deleteMany({ where: { userId } });
      if (branchIds.length > 0) {
        await tx.userBranch.createMany({ data: branchIds.map((branchId) => ({ tenantId: auth.tenantId, userId, branchId })) });
      }
    });
    if (disabling) await this.sessions.destroyAllForUser(userId);
    await this.log(auth, 'user.updated', userId, { roleId: role.id, branchIds, status });
  }

  /** The manager sets a new password for a user (e.g. a forgotten one). The user is signed out everywhere. */
  @Put(':id/password')
  @HttpCode(204)
  async setPassword(@Param('id') id: string, @Body() body: unknown, @Tenant() auth: TenantAuth) {
    const input = parse(setUserPasswordSchema, body);
    const user = await this.db.tenant(auth.tenantId).user.findFirst({
      where: { id: parseId(id) },
      select: { id: true, role: { select: { key: true } } },
    });
    if (!user) throw notFound();
    // Only a company manager may reset a company manager's password (no account takeover by a
    // user who merely has users.manage).
    if (user.role?.key === OWNER_ROLE_KEY && auth.roleKey !== OWNER_ROLE_KEY) throw forbidden('user.ownerOnly');
    await this.auth.setPasswordFor({ id: user.id, tenantId: auth.tenantId }, input.password, auth);
  }

  /** Usernames and emails are unique across the whole platform. */
  private async ensureUnique(username: string | null, email: string | undefined) {
    const or = [...(username ? [{ username }] : []), ...(email ? [{ email }] : [])];
    if (or.length === 0) return;
    const taken = await this.db.platform.user.findFirst({ where: { OR: or }, select: { username: true } });
    if (taken) throw conflict(username && taken.username === username ? 'username.taken' : 'email.taken');
  }

  private async requireRole(auth: TenantAuth, roleId: string) {
    const role = await this.db.tenant(auth.tenantId).role.findFirst({ where: { id: parseIdOr400(roleId) } });
    if (!role) throw badRequest('validation', { roleId: 'role.notFound' });
    return role;
  }

  private async requireBranches(auth: TenantAuth, ids: string[]): Promise<string[]> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) throw badRequest('validation', { branchIds: 'branches.required' });
    const found = await this.db.tenant(auth.tenantId).branch.count({ where: { id: { in: unique } } });
    if (found !== unique.length) throw badRequest('validation', { branchIds: 'branches.notFound' });
    return unique;
  }

  private log(auth: TenantAuth, action: string, entityId: string, meta?: Record<string, string | string[]>) {
    return this.audit.log({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action,
      entityType: 'User',
      entityId,
      ...(meta ? { meta } : {}),
      ip: auth.ip,
    });
  }
}

function parseIdOr400(value: string): string {
  try {
    return parseId(value);
  } catch {
    throw badRequest('validation', { roleId: 'role.notFound' });
  }
}
