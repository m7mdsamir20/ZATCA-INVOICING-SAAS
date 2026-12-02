import { Inject, Injectable } from '@nestjs/common';
import { generateToken, hashToken } from '@zatca/db';
import { isPermission, OWNER_ROLE_KEY, PERMISSIONS, type Permission } from '@zatca/shared';
import { CONFIG, type AppConfig } from '../config.js';
import { DatabaseService } from '../common/database.service.js';
import type { AuthContext } from './auth.types.js';

/** Refresh lastSeen/expiry at most this often, to avoid a write on every request. */
const TOUCH_INTERVAL_MS = 5 * 60_000;

@Injectable()
export class SessionService {
  constructor(
    private readonly db: DatabaseService,
    @Inject(CONFIG) private readonly config: AppConfig,
  ) {}

  get ttlMs(): number {
    return this.config.SESSION_TTL_HOURS * 3600_000;
  }

  /** However active a session is, it ends this long after sign-in (SECURITY.md L2). */
  get maxAgeMs(): number {
    return this.config.SESSION_MAX_DAYS * 24 * 3600_000;
  }

  /** Creates a new session and returns the raw cookie token (only its hash is stored). */
  async create(userId: string, meta: { ip: string; userAgent?: string }): Promise<string> {
    const { token, hash } = generateToken();
    await this.db.platform.session.create({
      data: {
        id: hash,
        userId,
        expiresAt: new Date(Date.now() + this.ttlMs),
        ip: meta.ip.slice(0, 45),
        userAgent: meta.userAgent?.slice(0, 255) ?? null,
      },
    });
    return token;
  }

  async destroy(token: string): Promise<void> {
    await this.db.platform.session.deleteMany({ where: { id: hashToken(token) } });
  }

  async destroyAllForUser(userId: string): Promise<void> {
    await this.db.platform.session.deleteMany({ where: { userId } });
  }

  /**
   * Resolves a cookie token to an auth context, or null when the session is missing, expired, or
   * the user / company is no longer allowed in. Permissions are re-read on every request, so a
   * role change or a disabled account takes effect immediately.
   */
  async resolve(token: string, ip: string): Promise<AuthContext | null> {
    if (token.length < 20 || token.length > 100) return null;
    const id = hashToken(token);
    const session = await this.db.platform.session.findUnique({
      where: { id },
      include: {
        user: {
          include: {
            tenant: { select: { status: true, subscriptionEnd: true } },
            role: { include: { permissions: true } },
            branches: { select: { branchId: true } },
          },
        },
      },
    });
    if (!session) return null;

    const now = Date.now();
    const { user } = session;
    // A platform admin session without a second factor can only predate 2FA: refuse it.
    const missingMfa = user.isPlatformAdmin && !user.totpEnabledAt;
    const tooOld = now - session.createdAt.getTime() >= this.maxAgeMs;
    if (session.expiresAt.getTime() <= now || tooOld || user.status !== 'ACTIVE' || missingMfa) {
      await this.db.platform.session.deleteMany({ where: { id } });
      return null;
    }

    let permissions: Permission[] = [];
    let branchIds: string[] = [];
    if (!user.isPlatformAdmin) {
      if (!user.tenantId || !user.tenant || !isTenantActive(user.tenant)) return null;
      if (user.role?.key === OWNER_ROLE_KEY) {
        permissions = [...PERMISSIONS];
        const branches = await this.db.tenant(user.tenantId).branch.findMany({ select: { id: true } });
        branchIds = branches.map((b) => b.id);
      } else {
        permissions = (user.role?.permissions ?? []).map((p) => p.permission).filter(isPermission);
        branchIds = user.branches.map((b) => b.branchId);
      }
    }

    if (now - session.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
      await this.db.platform.session.update({
        where: { id },
        data: {
          lastSeenAt: new Date(now),
          expiresAt: new Date(Math.min(now + this.ttlMs, session.createdAt.getTime() + this.maxAgeMs)),
        },
      });
    }

    return {
      sessionId: id,
      userId: user.id,
      isPlatformAdmin: user.isPlatformAdmin,
      tenantId: user.isPlatformAdmin ? null : user.tenantId,
      roleId: user.roleId ?? null,
      roleKey: user.role?.key ?? null,
      permissions: new Set(permissions),
      branchIds,
      mustChangePassword: user.mustChangePassword,
      ip,
    };
  }
}

/** A company can work only while ACTIVE and inside its subscription period. */
export function isTenantActive(tenant: { status: string; subscriptionEnd: Date }): boolean {
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  return tenant.status === 'ACTIVE' && tenant.subscriptionEnd.getTime() >= today.getTime();
}
