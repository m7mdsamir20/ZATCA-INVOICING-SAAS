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
import { canGrantRole, canManageUser, forbiddenField } from './delegation.js';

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
  role: { select: { id: true, key: true, nameAr: true, nameEn: true, permissions: { select: { permission: true } } } },
} as const;

type UserRow = {
  role: { id: string; key: string | null; nameAr: string; nameEn: string; permissions: { permission: string }[] } | null;
} & Record<string, unknown>;

/** API shape of a user, with `manageable` telling the UI whether the caller may edit them. */
const shape = (auth: TenantAuth, { role, ...user }: UserRow) => {
  const manageable = canManageUser(auth, { role });
  const { permissions: _, ...roleRef } = role ?? { permissions: [] };
  return { ...user, role: role ? roleRef : null, manageable };
};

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
    return users.map((user) => shape(auth, user));
  }

  /**
   * Choices for the user form: a user manager needs the roles without settings.manage.
   * Only what the caller may hand out is offered (see delegation.ts).
   */
  @Get('options')
  async options(@Tenant() auth: TenantAuth) {
    const roles = await this.db.tenant(auth.tenantId).role.findMany({
      orderBy: { createdAt: 'asc' },
      select: { id: true, key: true, nameAr: true, nameEn: true, permissions: { select: { permission: true } } },
    });
    return { roles: roles.filter((role) => canGrantRole(auth, role)).map(({ permissions: _, ...role }) => role) };
  }

  @Get(':id')
  async get(@Param('id') id: string, @Tenant() auth: TenantAuth) {
    const user = await this.db.tenant(auth.tenantId).user.findFirst({ where: { id: parseId(id) }, select: USER_SELECT });
    if (!user) throw notFound();
    return shape(auth, user);
  }

  /** Creates the user with the password the manager chose; the user can change it from their account. */
  @Post()
  async create(@Body() body: unknown, @Tenant() auth: TenantAuth) {
    const input = parse(createUserSchema, body);
    const db = this.db.tenant(auth.tenantId);
    const role = await this.requireGrantableRole(auth, input.roleId);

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
      },
    });
    await this.log(auth, 'user.created', user.id, { roleId: role.id });
    return { id: user.id };
  }

  @Put(':id')
  @HttpCode(204)
  async update(@Param('id') id: string, @Body() body: unknown, @Tenant() auth: TenantAuth) {
    const userId = parseId(id);
    const input = parse(updateUserSchema, body);
    const db = this.db.tenant(auth.tenantId);
    const existing = await db.user.findFirst({
      where: { id: userId },
      include: { role: { include: { permissions: true } } },
    });
    if (!existing) throw notFound();
    this.requireManageable(auth, existing);

    const role = await this.requireGrantableRole(auth, input.roleId);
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

    await db.user.update({
      where: { id: userId },
      data: { name: input.name, email: input.email ?? null, phone: input.phone ?? null, roleId: role.id, status },
    });
    if (disabling) await this.sessions.destroyAllForUser(userId);
    await this.log(auth, 'user.updated', userId, { roleId: role.id, status });
  }

  /** The manager sets a new password for a user (e.g. a forgotten one). The user is signed out everywhere. */
  @Put(':id/password')
  @HttpCode(204)
  async setPassword(@Param('id') id: string, @Body() body: unknown, @Tenant() auth: TenantAuth) {
    const input = parse(setUserPasswordSchema, body);
    const user = await this.db.tenant(auth.tenantId).user.findFirst({
      where: { id: parseId(id) },
      select: { id: true, role: { select: { key: true, permissions: true } } },
    });
    if (!user) throw notFound();
    // Resetting a password is an account takeover unless the caller already holds everything the
    // target user holds.
    this.requireManageable(auth, user);
    await this.auth.setPasswordFor({ id: user.id, tenantId: auth.tenantId }, input.password, auth);
  }

  /** Usernames and emails are unique across the whole platform. */
  private async ensureUnique(username: string | null, email: string | undefined) {
    const or = [...(username ? [{ username }] : []), ...(email ? [{ email }] : [])];
    if (or.length === 0) return;
    const taken = await this.db.platform.user.findFirst({ where: { OR: or }, select: { username: true } });
    if (taken) throw conflict(username && taken.username === username ? 'username.taken' : 'email.taken');
  }

  /** The role must exist in this company and be one the caller may hand out. */
  private async requireGrantableRole(auth: TenantAuth, roleId: string) {
    const role = await this.db.tenant(auth.tenantId).role.findFirst({
      where: { id: parseIdOr400(roleId) },
      include: { permissions: true },
    });
    if (!role) throw badRequest('validation', { roleId: 'role.notFound' });
    if (!canGrantRole(auth, role)) {
      throw forbiddenField('roleId', role.key === OWNER_ROLE_KEY ? 'user.ownerOnly' : 'role.beyondOwn');
    }
    return role;
  }

  /** Only a user with no more power than the caller may be edited, disabled or given a new password. */
  private requireManageable(
    auth: TenantAuth,
    user: { role: { key: string | null; permissions: { permission: string }[] } | null },
  ) {
    if (canManageUser(auth, user)) return;
    throw forbidden(user.role?.key === OWNER_ROLE_KEY ? 'user.ownerOnly' : 'user.outOfReach');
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
