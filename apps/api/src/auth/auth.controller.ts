import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import { changePasswordSchema, loginSchema, mfaCodeSchema, type CurrentUser, type LoginStep, type MfaEnrollment } from '@zatca/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { CONFIG, type AppConfig } from '../config.js';
import { parse } from '../common/validate.js';
import { AuthService, type LoginMeta } from './auth.service.js';
import { MfaService } from './mfa.service.js';
import type { AuthContext } from './auth.types.js';
import { AnyUser, Auth, Public } from './decorators.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly mfa: MfaService,
    @Inject(CONFIG) private readonly config: AppConfig,
  ) {}

  /** Step 1: username + password. Platform admins continue with a second factor (`next`). */
  @Public()
  @Post('login')
  @HttpCode(200)
  async login(@Body() body: unknown, @Req() req: FastifyRequest, @Res({ passthrough: true }) reply: FastifyReply): Promise<LoginStep> {
    const input = parse(loginSchema, body);
    const meta = loginMeta(req);
    const user = await this.auth.checkPassword(input, meta);
    if (this.mfa.isRequired(user)) {
      const { token, next } = await this.mfa.start(user);
      void reply.setCookie(this.config.mfaCookieName, token, {
        httpOnly: true,
        secure: this.config.isProduction,
        sameSite: 'strict',
        path: '/',
        maxAge: 5 * 60,
      });
      return { next };
    }
    this.openSession(reply, await this.auth.completeLogin(user, meta));
    return { next: 'done' };
  }

  /** Step 2: the authenticator code (or a one-time recovery code). */
  @Public()
  @Post('login/totp')
  @HttpCode(200)
  async loginTotp(@Body() body: unknown, @Req() req: FastifyRequest, @Res({ passthrough: true }) reply: FastifyReply): Promise<LoginStep> {
    const { code } = parse(mfaCodeSchema, body);
    const meta = loginMeta(req);
    const { user, method } = await this.mfa.verify(req.cookies?.[this.config.mfaCookieName], code, meta);
    this.openSession(reply, await this.auth.completeLogin(user, meta, method));
    return { next: 'done' };
  }

  /** First sign-in of a platform admin: the authenticator secret to scan. */
  @Public()
  @Post('login/enroll')
  @HttpCode(200)
  enrollStart(@Req() req: FastifyRequest): Promise<MfaEnrollment> {
    return this.mfa.enrollStart(req.cookies?.[this.config.mfaCookieName], loginMeta(req));
  }

  /** Confirms the app with one code; signs in and returns the recovery codes (shown once). */
  @Public()
  @Post('login/enroll/confirm')
  @HttpCode(200)
  async enrollConfirm(@Body() body: unknown, @Req() req: FastifyRequest, @Res({ passthrough: true }) reply: FastifyReply): Promise<LoginStep> {
    const { code } = parse(mfaCodeSchema, body);
    const meta = loginMeta(req);
    const { user, recoveryCodes } = await this.mfa.enrollConfirm(req.cookies?.[this.config.mfaCookieName], code, meta);
    this.openSession(reply, await this.auth.completeLogin(user, meta, 'totp'));
    return { next: 'done', recoveryCodes };
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: FastifyRequest, @Res({ passthrough: true }) reply: FastifyReply) {
    await this.auth.logout(req.cookies?.[this.config.cookieName]);
    void reply.clearCookie(this.config.cookieName, { path: '/' });
  }

  /** Sets the session cookie and drops the second-step cookie. */
  private openSession(reply: FastifyReply, token: string) {
    void reply.setCookie(this.config.cookieName, token, {
      httpOnly: true,
      secure: this.config.isProduction,
      sameSite: 'lax',
      path: '/',
      maxAge: this.config.SESSION_TTL_HOURS * 3600,
    });
    void reply.clearCookie(this.config.mfaCookieName, { path: '/' });
  }

  @AnyUser()
  @Post('change-password')
  @HttpCode(204)
  async changePassword(@Body() body: unknown, @Auth() auth: AuthContext) {
    await this.auth.changeOwnPassword(auth, parse(changePasswordSchema, body));
  }

  @AnyUser()
  @Get('me')
  me(@Auth() auth: AuthContext): Promise<CurrentUser> {
    return this.auth.currentUser(auth);
  }
}

function loginMeta(req: FastifyRequest): LoginMeta {
  const userAgent = req.headers['user-agent'];
  return { ip: req.ip, ...(userAgent ? { userAgent } : {}) };
}
