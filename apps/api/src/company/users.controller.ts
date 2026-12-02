import { Body, Controller, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { createUserSchema, OWNER_ROLE_KEY, updateUserSchema } from '@zatca/shared';
import { AuthService } from '../auth/auth.service.js';
import type { TenantAuth } from '../auth/auth.types.js';
import { RequirePermissions, Tenant } from '../auth/decorators.js';
import { SessionService } from '../auth/session.service.js';
import { AuditService } from '../common/audit.service.js';
import { DatabaseService } from '../common/database.service.js';
import { badRequest, conflict, forbidden, notFound } from '../common/errors.js';
import { parse, parseId } from '../common/validate.js';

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

  /** Creates the user as INVITED and emails a set-password link — nobody ever types their password for them. */
  @Post()
  async create(@Body() body: unknown, @Tenant() auth: TenantAuth) {
    const input = parse(createUserSchema, body);
    const db = this.db.tenant(auth.tenantId);
    const role = await this.requireRole(auth, input.roleId);
    const branchIds = role.key === OWNER_ROLE_KEY ? [] : await this.requireBranches(auth, input.branchIds);

    // Usernames and emails are unique across the whole platform.
    const taken = await this.db.platform.user.findFirst({
      where: { OR: [{ username: input.username }, { email: input.email }] },
      select: { username: true },
    });
    if (taken) throw conflict(taken.username === input.username ? 'username.taken' : 'email.taken');

    const user = await db.user.create({
      data: {
        tenantId: auth.tenantId,
        roleId: role.id,
        name: input.name,
        username: input.username,
        email: input.email,
        phone: input.phone ?? null,
        status: 'INVITED',
        branches: { create: branchIds.map((branchId) => ({ tenantId: auth.tenantId, branchId })) },
      },
    });
    await this.auth.sendPasswordLink(user.id, 'INVITE');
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
    // An INVITED user stays INVITED until they set a password; only ACTIVE <-> DISABLED is editable.
    const status = existing.status === 'INVITED' && input.status === 'ACTIVE' ? 'INVITED' : input.status;

    await db.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { name: input.name, phone: input.phone ?? null, roleId: role.id, status },
      });
      await tx.userBranch.deleteMany({ where: { userId } });
      if (branchIds.length > 0) {
        await tx.userBranch.createMany({ data: branchIds.map((branchId) => ({ tenantId: auth.tenantId, userId, branchId })) });
      }
    });
    if (disabling) await this.sessions.destroyAllForUser(userId);
    await this.log(auth, 'user.updated', userId, { roleId: role.id, branchIds, status });
  }

  @Post(':id/resend-invite')
  @HttpCode(204)
  async resendInvite(@Param('id') id: string, @Tenant() auth: TenantAuth) {
    const user = await this.db.tenant(auth.tenantId).user.findFirst({ where: { id: parseId(id) } });
    if (!user) throw notFound();
    if (user.status !== 'INVITED') throw badRequest('user.notInvited');
    await this.auth.sendPasswordLink(user.id, 'INVITE');
    await this.log(auth, 'user.invite_resent', user.id);
  }

  /** Sends a reset link to the user's own email. The manager never sees or sets the password. */
  @Post(':id/reset-password')
  @HttpCode(204)
  async resetPassword(@Param('id') id: string, @Tenant() auth: TenantAuth) {
    const user = await this.db.tenant(auth.tenantId).user.findFirst({ where: { id: parseId(id) } });
    if (!user) throw notFound();
    if (user.status !== 'ACTIVE') throw badRequest('user.notActive');
    await this.auth.sendPasswordLink(user.id, 'RESET');
    await this.log(auth, 'user.password_reset_sent', user.id);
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
