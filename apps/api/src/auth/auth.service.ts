import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { generateToken, hashToken, INVITE_TTL_HOURS, RESET_TTL_HOURS, setPasswordUrl } from '@zatca/db';
import { OWNER_ROLE_KEY, PERMISSIONS, isPermission, type CurrentUser, type LoginInput } from '@zatca/shared';
import { CONFIG, type AppConfig } from '../config.js';
import { AuditService } from '../common/audit.service.js';
import { DatabaseService } from '../common/database.service.js';
import { ApiError, badRequest, unauthorized } from '../common/errors.js';
import { Mailer } from '../common/mail.service.js';
import type { AuthContext } from './auth.types.js';
import { hashPassword, verifyAgainstDummy, verifyPassword } from './password.js';
import { isTenantActive, SessionService } from './session.service.js';

const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;

@Injectable()
export class AuthService {
  constructor(
    private readonly db: DatabaseService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
    private readonly mailer: Mailer,
    @Inject(CONFIG) private readonly config: AppConfig,
  ) {}

  /** Returns a new session token. Every failure looks the same to the caller, except a lockout. */
  async login(input: LoginInput, meta: { ip: string; userAgent?: string }): Promise<string> {
    const user = await this.db.platform.user.findFirst({
      where: { OR: [{ username: input.login }, { email: input.login }] },
      include: { tenant: { select: { status: true, subscriptionEnd: true } } },
    });

    if (!user?.passwordHash || user.status !== 'ACTIVE') {
      await verifyAgainstDummy(input.password);
      throw unauthorized('auth.invalid');
    }

    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      throw new ApiError(HttpStatus.TOO_MANY_REQUESTS, 'auth.locked');
    }

    if (!(await verifyPassword(user.passwordHash, input.password))) {
      const failed = user.failedLogins + 1;
      const lock = failed >= MAX_FAILED_LOGINS;
      await this.db.platform.user.update({
        where: { id: user.id },
        data: {
          failedLogins: lock ? 0 : failed,
          lockedUntil: lock ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null,
        },
      });
      await this.audit.log({
        tenantId: user.tenantId,
        actorId: user.id,
        action: lock ? 'auth.locked' : 'auth.login_failed',
        ip: meta.ip,
      });
      throw unauthorized('auth.invalid');
    }

    if (!user.isPlatformAdmin && (!user.tenant || !isTenantActive(user.tenant))) {
      throw new ApiError(HttpStatus.FORBIDDEN, 'subscription.inactive');
    }

    await this.db.platform.user.update({
      where: { id: user.id },
      data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() },
    });
    const token = await this.sessions.create(user.id, meta);
    await this.audit.log({ tenantId: user.tenantId, actorId: user.id, action: 'auth.login', ip: meta.ip });
    return token;
  }

  async logout(token: string | undefined): Promise<void> {
    if (token) await this.sessions.destroy(token);
  }

  /** Sets the password from an invite/reset link. All existing sessions of that user are revoked. */
  async setPassword(token: string, password: string, ip: string): Promise<void> {
    const record = await this.db.platform.authToken.findUnique({ where: { tokenHash: hashToken(token) } });
    if (!record || record.usedAt || record.expiresAt.getTime() <= Date.now()) {
      throw badRequest('token.invalid');
    }
    const passwordHash = await hashPassword(password);

    // Claiming the token with a conditional update makes a double-submit harmless.
    const claimed = await this.db.platform.authToken.updateMany({
      where: { id: record.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (claimed.count !== 1) throw badRequest('token.invalid');

    const user = await this.db.platform.user.findUniqueOrThrow({ where: { id: record.userId } });
    if (user.status === 'DISABLED') throw badRequest('token.invalid');

    await this.db.platform.user.update({
      where: { id: user.id },
      data: { passwordHash, status: 'ACTIVE', failedLogins: 0, lockedUntil: null },
    });
    await this.sessions.destroyAllForUser(user.id);
    await this.audit.log({
      tenantId: user.tenantId,
      actorId: user.id,
      action: record.purpose === 'INVITE' ? 'auth.invite_accepted' : 'auth.password_reset',
      ip,
    });
  }

  /** Issues a one-time link (invalidating older ones) and emails it. */
  async sendPasswordLink(userId: string, purpose: 'INVITE' | 'RESET'): Promise<void> {
    const user = await this.db.platform.user.findUniqueOrThrow({ where: { id: userId } });
    const { token, hash } = generateToken();
    const ttlHours = purpose === 'INVITE' ? INVITE_TTL_HOURS : RESET_TTL_HOURS;
    await this.db.platform.$transaction([
      this.db.platform.authToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: new Date() } }),
      this.db.platform.authToken.create({
        data: { userId, tokenHash: hash, purpose, expiresAt: new Date(Date.now() + ttlHours * 3600_000) },
      }),
    ]);

    const url = setPasswordUrl(this.config.APP_ORIGIN, token);
    await this.mailer.send(
      purpose === 'INVITE'
        ? {
            to: user.email,
            subject: 'دعوة للانضمام — نظام الفواتير الإلكترونية',
            text: `أهلاً ${user.name}،\n\nتمت إضافتك إلى نظام الفواتير الإلكترونية.\nاسم الدخول: ${user.username}\n\nاضغط على الرابط لتعيين كلمة المرور (صالح ${ttlHours} ساعة):\n${url}\n`,
          }
        : {
            to: user.email,
            subject: 'إعادة تعيين كلمة المرور',
            text: `أهلاً ${user.name}،\n\nلإعادة تعيين كلمة المرور اضغط على الرابط (صالح ساعة واحدة):\n${url}\n\nلو ماطلبتش ده، تجاهل الرسالة.\n`,
          },
    );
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
