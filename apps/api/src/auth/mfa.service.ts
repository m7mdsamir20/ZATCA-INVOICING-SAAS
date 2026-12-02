import { Inject, Injectable } from '@nestjs/common';
import { generateToken, hashToken } from '@zatca/db';
import type { MfaEnrollment } from '@zatca/shared';
import QRCode from 'qrcode';
import { CONFIG, type AppConfig } from '../config.js';
import { AuditService } from '../common/audit.service.js';
import { DatabaseService } from '../common/database.service.js';
import { badRequest, unauthorized } from '../common/errors.js';
import { SecretBox } from '../common/secret-box.js';
import { AuthService, type LoginMeta, type SignInUser } from './auth.service.js';
import { signInKey, ThrottleService } from './throttle.service.js';
import { generateRecoveryCodes, generateTotpSecret, hashRecoveryCode, otpauthUrl, verifyTotp } from './totp.js';

const CHALLENGE_MINUTES = 5;
const MAX_ATTEMPTS = 5;

type Purpose = 'totp' | 'enroll';

/**
 * Second sign-in factor (SECURITY.md H3). Platform administrators must use an authenticator app:
 *  password OK → a 5-minute challenge (httpOnly cookie) → either enter the 6-digit code, or —
 *  the first time — scan a QR code, confirm a code, and receive ten one-time recovery codes.
 * Wrong codes count toward the same lockouts as wrong passwords (this device+IP, then the account).
 */
@Injectable()
export class MfaService {
  constructor(
    private readonly db: DatabaseService,
    private readonly auth: AuthService,
    private readonly audit: AuditService,
    private readonly box: SecretBox,
    private readonly throttle: ThrottleService,
    @Inject(CONFIG) private readonly config: AppConfig,
  ) {}

  /** Who needs a second factor: every platform admin, and anyone who has set one up. */
  isRequired(user: SignInUser): boolean {
    return user.isPlatformAdmin || user.totpEnabledAt !== null;
  }

  /** Starts the second step; returns the cookie token and what the user must do next. */
  async start(user: SignInUser): Promise<{ token: string; next: Purpose }> {
    const next: Purpose = user.totpEnabledAt ? 'totp' : 'enroll';
    const { token, hash } = generateToken();
    await this.db.platform.loginChallenge.deleteMany({ where: { OR: [{ userId: user.id }, { expiresAt: { lt: new Date() } }] } });
    await this.db.platform.loginChallenge.create({
      data: { id: hash, userId: user.id, purpose: next, expiresAt: new Date(Date.now() + CHALLENGE_MINUTES * 60_000) },
    });
    return { token, next };
  }

  /** Signs in with an authenticator code or a recovery code. Returns the user to open a session for. */
  async verify(token: string | undefined, code: string, meta: LoginMeta) {
    const { challenge, user } = await this.load(token, 'totp', meta);
    let method: 'totp' | 'recovery' | null = null;

    if (/^\d{6}$/.test(code)) {
      const secret = this.box.open(user.totpSecretEnc!, totpContext(user.id));
      const step = verifyTotp(secret, code, user.totpLastStep);
      // Conditional update: two requests racing with the same code cannot both win.
      if (step !== null) {
        const { count } = await this.db.platform.user.updateMany({
          where: { id: user.id, OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }] },
          data: { totpLastStep: step },
        });
        if (count === 1) method = 'totp';
      }
    } else {
      const { count } = await this.db.platform.recoveryCode.updateMany({
        where: { userId: user.id, codeHash: hashRecoveryCode(code), usedAt: null },
        data: { usedAt: new Date() },
      });
      if (count === 1) method = 'recovery';
    }

    if (!method) return this.fail(challenge, user, meta);
    await this.db.platform.loginChallenge.deleteMany({ where: { id: challenge.id } });
    if (method === 'recovery') {
      await this.audit.log({ tenantId: user.tenantId, actorId: user.id, action: 'auth.recovery_code_used', ip: meta.ip });
    }
    return { user, method };
  }

  /** First-time setup: the secret to scan (the same one on every call within the challenge). */
  async enrollStart(token: string | undefined, meta: LoginMeta): Promise<MfaEnrollment> {
    const { challenge, user } = await this.load(token, 'enroll', meta);
    let sealed = challenge.secretEnc;
    if (!sealed) {
      // Two requests can arrive together (e.g. React running an effect twice): a single conditional
      // UPDATE lets only the first secret in, and everyone then reads back the one that won.
      await this.db.platform.loginChallenge.updateMany({
        where: { id: challenge.id, secretEnc: null },
        data: { secretEnc: this.box.seal(generateTotpSecret(), enrollContext(challenge.id)) },
      });
      sealed = (await this.db.platform.loginChallenge.findUniqueOrThrow({ where: { id: challenge.id } })).secretEnc!;
    }
    const secret = this.box.open(sealed, enrollContext(challenge.id));
    const url = otpauthUrl(secret, new URL(this.config.APP_ORIGIN).host, user.username);
    return {
      secret: secret.match(/.{1,4}/g)!.join(' '),
      otpauthUrl: url,
      qrDataUrl: await QRCode.toDataURL(url, { errorCorrectionLevel: 'M', margin: 1, width: 220 }),
    };
  }

  /** Confirms the app works (one valid code), stores the secret and issues recovery codes. */
  async enrollConfirm(token: string | undefined, code: string, meta: LoginMeta) {
    const { challenge, user } = await this.load(token, 'enroll', meta);
    if (!challenge.secretEnc) throw unauthorized('auth.mfaExpired');
    const secret = this.box.open(challenge.secretEnc, enrollContext(challenge.id));
    const step = verifyTotp(secret, code, null);
    if (step === null) return this.fail(challenge, user, meta);

    const recoveryCodes = generateRecoveryCodes();
    await this.db.platform.$transaction([
      this.db.platform.user.update({
        where: { id: user.id },
        data: { totpSecretEnc: this.box.seal(secret, totpContext(user.id)), totpEnabledAt: new Date(), totpLastStep: step },
      }),
      this.db.platform.recoveryCode.deleteMany({ where: { userId: user.id } }),
      this.db.platform.recoveryCode.createMany({
        data: recoveryCodes.map((c) => ({ userId: user.id, codeHash: hashRecoveryCode(c) })),
      }),
      this.db.platform.loginChallenge.deleteMany({ where: { id: challenge.id } }),
    ]);
    await this.audit.log({ tenantId: user.tenantId, actorId: user.id, action: 'auth.mfa_enabled', ip: meta.ip });
    return { user, recoveryCodes };
  }

  private async load(token: string | undefined, purpose: Purpose, meta: LoginMeta) {
    const challenge = token && token.length >= 20 && token.length <= 100
      ? await this.db.platform.loginChallenge.findUnique({ where: { id: hashToken(token) } })
      : null;
    if (!challenge || challenge.purpose !== purpose || challenge.expiresAt.getTime() <= Date.now()) {
      throw unauthorized('auth.mfaExpired');
    }
    const user = await this.db.platform.user.findUnique({ where: { id: challenge.userId } });
    if (!user || user.status !== 'ACTIVE') throw unauthorized('auth.mfaExpired');
    this.auth.assertNotLocked(user);
    await this.throttle.assertOpen(signInKey({ userId: user.id }, meta.ip));
    if (purpose === 'totp' && !user.totpSecretEnc) throw unauthorized('auth.mfaExpired');
    return { challenge, user };
  }

  /** Wrong code: counts toward the lockout; after 5 wrong codes the user starts over. */
  private async fail(
    challenge: { id: string; attempts: number },
    user: { id: string; tenantId: string | null },
    meta: LoginMeta,
  ): Promise<never> {
    await this.auth.recordFailure(user, meta, 'auth.mfa_failed');
    if (challenge.attempts + 1 >= MAX_ATTEMPTS) {
      await this.db.platform.loginChallenge.deleteMany({ where: { id: challenge.id } });
      throw unauthorized('auth.mfaExpired');
    }
    await this.db.platform.loginChallenge.update({ where: { id: challenge.id }, data: { attempts: { increment: 1 } } });
    throw badRequest('validation', { code: 'mfa.invalid' });
  }
}

const totpContext = (userId: string) => `totp:${userId}`;
const enrollContext = (challengeId: string) => `enroll:${challengeId}`;
