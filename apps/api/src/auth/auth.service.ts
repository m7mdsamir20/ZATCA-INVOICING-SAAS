import { HttpStatus, Injectable } from '@nestjs/common';
import { OWNER_ROLE_KEY, PERMISSIONS, isPermission, type ChangePasswordInput, type CurrentUser, type LoginInput } from '@zatca/shared';
import { AuditService } from '../common/audit.service.js';
import { DatabaseService } from '../common/database.service.js';
import { ApiError, badRequest, unauthorized } from '../common/errors.js';
import type { AuthContext } from './auth.types.js';
import { hashPassword, verifyAgainstDummy, verifyPassword } from './password.js';
import { isTenantActive, SessionService } from './session.service.js';
import { SIGN_IN_RULE, signInKey, ThrottleService, type ThrottleRule } from './throttle.service.js';

export type LoginMeta = { ip: string; userAgent?: string };
export type SignInUser = {
  id: string;
  tenantId: string | null;
  username: string;
  isPlatformAdmin: boolean;
  failedLogins: number;
  totpEnabledAt: Date | null;
};

/**
 * Account-wide backstop across all devices (SECURITY.md M1). Each device+IP is locked much earlier
 * (SIGN_IN_RULE), so one attacker can no longer lock the real user out; only a wide, distributed
 * attack reaches this.
 */
const ACCOUNT_MAX_FAILURES = 30;
const ACCOUNT_LOCK_MINUTES = 15;
/** Wrong "current password" on the change-password form, per account+IP (SECURITY.md L3). */
const CHANGE_PASSWORD_RULE: ThrottleRule = { max: 5, windowMinutes: 15, lockMinutes: 15 };

@Injectable()
export class AuthService {
  constructor(
    private readonly db: DatabaseService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
    private readonly throttle: ThrottleService,
  ) {}

  /**
   * First sign-in step: returns the user when the password is right and they may sign in.
   * Every failure looks the same to the caller, except a lockout; and an unknown login locks
   * exactly like a real one, so the lockout does not reveal which accounts exist. Creates no session.
   */
  async checkPassword(input: LoginInput, meta: LoginMeta): Promise<SignInUser> {
    const user = await this.db.platform.user.findFirst({
      where: { OR: [{ username: input.login }, { email: input.login }] },
      include: { tenant: { select: { status: true, subscriptionEnd: true } } },
    });

    const key = signInKey(user ? { userId: user.id } : { login: input.login }, meta.ip);
    await this.throttle.assertOpen(key);

    if (!user?.passwordHash || user.status !== 'ACTIVE') {
      await verifyAgainstDummy(input.password);
      await this.throttle.fail(key, SIGN_IN_RULE);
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

  /**
   * A wrong password or a wrong second-factor code: both count toward the same lockouts: this
   * device+IP after 5, the whole account after 30 (from anywhere).
   */
  async recordFailure(user: { id: string; tenantId: string | null }, meta: LoginMeta, action: string): Promise<void> {
    const deviceLocked = await this.throttle.fail(signInKey({ userId: user.id }, meta.ip), SIGN_IN_RULE);
    const { failedLogins } = await this.db.platform.user.update({
      where: { id: user.id },
      data: { failedLogins: { increment: 1 } },
      select: { failedLogins: true },
    });
    const accountLocked = failedLogins >= ACCOUNT_MAX_FAILURES;
    if (accountLocked) {
      await this.db.platform.user.update({
        where: { id: user.id },
        data: { failedLogins: 0, lockedUntil: new Date(Date.now() + ACCOUNT_LOCK_MINUTES * 60_000) },
      });
    }
    await this.audit.log({
      tenantId: user.tenantId,
      actorId: user.id,
      action: accountLocked ? 'auth.locked' : deviceLocked ? 'auth.locked_device' : action,
      ip: meta.ip,
    });
  }

  /** Last sign-in step: clears the failure counter and opens a session. */
  async completeLogin(user: { id: string; tenantId: string | null }, meta: LoginMeta, method = 'password'): Promise<string> {
    await this.db.platform.user.update({
      where: { id: user.id },
      data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() },
    });
    await this.throttle.clear(signInKey({ userId: user.id }, meta.ip));
    const token = await this.sessions.create(user.id, meta);
    await this.audit.log({ tenantId: user.tenantId, actorId: user.id, action: 'auth.login', meta: { method }, ip: meta.ip });
    return token;
  }

  async logout(token: string | undefined): Promise<void> {
    if (token) await this.sessions.destroy(token);
  }

  /**
   * A signed-in user changes their own password. Their other sessions are signed out. Wrong
   * current passwords are limited per account+IP, so a stolen session can't be used to guess it.
   */
  async changeOwnPassword(auth: AuthContext, input: ChangePasswordInput): Promise<void> {
    const key = `change-password|${auth.userId}|${auth.ip}`;
    await this.throttle.assertOpen(key);
    const user = await this.db.platform.user.findUniqueOrThrow({ where: { id: auth.userId } });
    if (!user.passwordHash || !(await verifyPassword(user.passwordHash, input.currentPassword))) {
      await this.throttle.fail(key, CHANGE_PASSWORD_RULE);
      await this.audit.log({ tenantId: user.tenantId, actorId: user.id, action: 'auth.password_change_failed', ip: auth.ip });
      throw badRequest('validation', { currentPassword: 'password.currentWrong' });
    }
    if (input.newPassword === input.currentPassword) {
      // Matters after the platform admin set it (M3): the new one must really be new.
      throw badRequest('validation', { newPassword: 'password.sameAsCurrent' });
    }
    await this.throttle.clear(key);
    const passwordHash = await hashPassword(input.newPassword);
    await this.db.platform.user.update({ where: { id: user.id }, data: { passwordHash, mustChangePassword: false } });
    await this.db.platform.session.deleteMany({ where: { userId: user.id, id: { not: auth.sessionId } } });
    await this.audit.log({ tenantId: user.tenantId, actorId: user.id, action: 'auth.password_changed', ip: auth.ip });
  }

  /**
   * Sets another user's password (company manager → their users, platform admin → company
   * managers). Callers must have already checked that the target belongs to them. Clears any
   * lockout and signs the user out everywhere. With `mustChange`, the user has to pick their own
   * password at the next sign-in before doing anything else (SECURITY.md M3).
   */
  async setPasswordFor(
    target: { id: string; tenantId: string | null },
    password: string,
    actor: AuthContext,
    options: { mustChange?: boolean } = {},
  ): Promise<void> {
    const passwordHash = await hashPassword(password);
    await this.db.platform.user.update({
      where: { id: target.id },
      data: { passwordHash, failedLogins: 0, lockedUntil: null, mustChangePassword: options.mustChange ?? false },
    });
    await this.sessions.destroyAllForUser(target.id);
    await this.audit.log({
      tenantId: target.tenantId,
      actorId: actor.userId,
      action: 'user.password_set',
      entityType: 'User',
      entityId: target.id,
      meta: { mustChange: options.mustChange ?? false },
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
      mustChangePassword: user.mustChangePassword,
      company: user.tenant,
      role: user.role,
      permissions: user.role?.key === OWNER_ROLE_KEY ? [...PERMISSIONS] : [...auth.permissions].filter(isPermission),
      branches,
    };
  }
}
