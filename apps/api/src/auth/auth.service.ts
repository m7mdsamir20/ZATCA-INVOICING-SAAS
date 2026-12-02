import { HttpStatus, Injectable } from '@nestjs/common';
import { OWNER_ROLE_KEY, PERMISSIONS, isPermission, type ChangePasswordInput, type CurrentUser, type LoginInput } from '@zatca/shared';
import { AuditService } from '../common/audit.service.js';
import { DatabaseService } from '../common/database.service.js';
import { ApiError, badRequest, unauthorized } from '../common/errors.js';
import type { AuthContext } from './auth.types.js';
import { hashPassword, verifyAgainstDummy, verifyPassword } from './password.js';
import { isTenantActive, SessionService } from './session.service.js';

export type LoginMeta = { ip: string; userAgent?: string };
export type SignInUser = {
  id: string;
  tenantId: string | null;
  username: string;
  isPlatformAdmin: boolean;
  failedLogins: number;
  totpEnabledAt: Date | null;
};

const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;

@Injectable()
export class AuthService {
  constructor(
    private readonly db: DatabaseService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
  ) {}

  /**
   * First sign-in step: returns the user when the password is right and they may sign in.
   * Every failure looks the same to the caller, except a lockout. Creates no session.
   */
  async checkPassword(input: LoginInput, meta: LoginMeta): Promise<SignInUser> {
    const user = await this.db.platform.user.findFirst({
      where: { OR: [{ username: input.login }, { email: input.login }] },
      include: { tenant: { select: { status: true, subscriptionEnd: true } } },
    });

    if (!user?.passwordHash || user.status !== 'ACTIVE') {
      await verifyAgainstDummy(input.password);
      throw unauthorized('auth.invalid');
    }

    this.assertNotLocked(user);

    if (!(await verifyPassword(user.passwordHash, input.password))) {
      await this.recordFailure(user, meta, 'auth.login_failed');
      throw unauthorized('auth.invalid');
    }

    if (!user.isPlatformAdmin && (!user.tenant || !isTenantActive(user.tenant))) {
      throw new ApiError(HttpStatus.FORBIDDEN, 'subscription.inactive');
    }
    return user;
  }

  assertNotLocked(user: { lockedUntil: Date | null }): void {
    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      throw new ApiError(HttpStatus.TOO_MANY_REQUESTS, 'auth.locked');
    }
  }

  /** A wrong password or a wrong second-factor code: both count toward the same lockout. */
  async recordFailure(user: { id: string; tenantId: string | null; failedLogins: number }, meta: LoginMeta, action: string): Promise<void> {
    const failed = user.failedLogins + 1;
    const lock = failed >= MAX_FAILED_LOGINS;
    await this.db.platform.user.update({
      where: { id: user.id },
      data: {
        failedLogins: lock ? 0 : failed,
        lockedUntil: lock ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null,
      },
    });
    await this.audit.log({ tenantId: user.tenantId, actorId: user.id, action: lock ? 'auth.locked' : action, ip: meta.ip });
  }

  /** Last sign-in step: clears the failure counter and opens a session. */
  async completeLogin(user: { id: string; tenantId: string | null }, meta: LoginMeta, method = 'password'): Promise<string> {
    await this.db.platform.user.update({
      where: { id: user.id },
      data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() },
    });
    const token = await this.sessions.create(user.id, meta);
    await this.audit.log({ tenantId: user.tenantId, actorId: user.id, action: 'auth.login', meta: { method }, ip: meta.ip });
    return token;
  }

  async logout(token: string | undefined): Promise<void> {
    if (token) await this.sessions.destroy(token);
  }

  /** A signed-in user changes their own password. Their other sessions are signed out. */
  async changeOwnPassword(auth: AuthContext, input: ChangePasswordInput): Promise<void> {
    const user = await this.db.platform.user.findUniqueOrThrow({ where: { id: auth.userId } });
    if (!user.passwordHash || !(await verifyPassword(user.passwordHash, input.currentPassword))) {
      await this.audit.log({ tenantId: user.tenantId, actorId: user.id, action: 'auth.password_change_failed', ip: auth.ip });
      throw badRequest('validation', { currentPassword: 'password.currentWrong' });
    }
    const passwordHash = await hashPassword(input.newPassword);
    await this.db.platform.user.update({ where: { id: user.id }, data: { passwordHash } });
    await this.db.platform.session.deleteMany({ where: { userId: user.id, id: { not: auth.sessionId } } });
    await this.audit.log({ tenantId: user.tenantId, actorId: user.id, action: 'auth.password_changed', ip: auth.ip });
  }

  /**
   * Sets another user's password (company manager → their users, platform admin → company
   * managers). Callers must have already checked that the target belongs to them. Clears any
   * lockout and signs the user out everywhere.
   */
  async setPasswordFor(target: { id: string; tenantId: string | null }, password: string, actor: AuthContext): Promise<void> {
    const passwordHash = await hashPassword(password);
    await this.db.platform.user.update({
      where: { id: target.id },
      data: { passwordHash, failedLogins: 0, lockedUntil: null },
    });
    await this.sessions.destroyAllForUser(target.id);
    await this.audit.log({
      tenantId: target.tenantId,
      actorId: actor.userId,
      action: 'user.password_set',
      entityType: 'User',
      entityId: target.id,
      ip: actor.ip,
    });
  }

  async currentUser(auth: AuthContext): Promise<CurrentUser> {
    const user = await this.db.platform.user.findUniqueOrThrow({
      where: { id: auth.userId },
      include: {
        tenant: { select: { id: true, nameAr: true, nameEn: true } },
        role: { select: { id: true, key: true, nameAr: true, nameEn: true } },
      },
    });
    const branches = auth.tenantId
      ? await this.db.tenant(auth.tenantId).branch.findMany({
          where: { id: { in: [...auth.branchIds] }, isActive: true },
          select: { id: true, nameAr: true, nameEn: true },
          orderBy: { createdAt: 'asc' },
        })
      : [];
    return {
      id: user.id,
      name: user.name,
      username: user.username,
      email: user.email,
      locale: user.locale === 'en' ? 'en' : 'ar',
      isPlatformAdmin: user.isPlatformAdmin,
      company: user.tenant,
      role: user.role,
      permissions: user.role?.key === OWNER_ROLE_KEY ? [...PERMISSIONS] : [...auth.permissions].filter(isPermission),
      branches,
    };
  }
}
