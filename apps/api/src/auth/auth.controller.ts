import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import { loginSchema, setPasswordSchema, type CurrentUser } from '@zatca/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { CONFIG, type AppConfig } from '../config.js';
import { parse } from '../common/validate.js';
import { AuthService } from './auth.service.js';
import type { AuthContext } from './auth.types.js';
import { AnyUser, Auth, Public } from './decorators.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    @Inject(CONFIG) private readonly config: AppConfig,
  ) {}

  @Public()
  @Post('login')
  @HttpCode(204)
  async login(@Body() body: unknown, @Req() req: FastifyRequest, @Res({ passthrough: true }) reply: FastifyReply) {
    const input = parse(loginSchema, body);
    const userAgent = req.headers['user-agent'];
    const token = await this.auth.login(input, { ip: req.ip, ...(userAgent ? { userAgent } : {}) });
    void reply.setCookie(this.config.cookieName, token, {
      httpOnly: true,
      secure: this.config.isProduction,
      sameSite: 'lax',
      path: '/',
      maxAge: this.config.SESSION_TTL_HOURS * 3600,
    });
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: FastifyRequest, @Res({ passthrough: true }) reply: FastifyReply) {
    await this.auth.logout(req.cookies?.[this.config.cookieName]);
    void reply.clearCookie(this.config.cookieName, { path: '/' });
  }

  @Public()
  @Post('set-password')
  @HttpCode(204)
  async setPassword(@Body() body: unknown, @Req() req: FastifyRequest) {
    const input = parse(setPasswordSchema, body);
    await this.auth.setPassword(input.token, input.password, req.ip);
  }

  @AnyUser()
  @Get('me')
  me(@Auth() auth: AuthContext): Promise<CurrentUser> {
    return this.auth.currentUser(auth);
  }
}
