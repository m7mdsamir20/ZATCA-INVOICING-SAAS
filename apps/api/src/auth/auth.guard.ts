import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Permission } from '@zatca/shared';
import type { FastifyRequest } from 'fastify';
import { CONFIG, type AppConfig } from '../config.js';
import { forbidden, notFound, unauthorized } from '../common/errors.js';
import { ANY_USER, IS_PUBLIC, PLATFORM_ONLY, REQUIRED_PERMISSIONS } from './decorators.js';
import { SessionService } from './session.service.js';

/**
 * Global guard — every route is authenticated unless marked @Public().
 *  - platform admins may only reach @PlatformOnly() routes (they never see company data)
 *  - company users never reach @PlatformOnly() routes (404, the area does not exist for them)
 *  - @RequirePermissions() is enforced here, server-side, regardless of what the UI shows
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
    @Inject(CONFIG) private readonly config: AppConfig,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    const request = context.switchToHttp().getRequest<FastifyRequest>();

    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const token = request.cookies?.[this.config.cookieName];
    const auth = token ? await this.sessions.resolve(token, request.ip) : null;
    if (!auth) throw unauthorized();
    request.auth = auth;

    // Only "me", change-password and sign-out are open until a password set by someone else is replaced.
    if (this.reflector.getAllAndOverride<boolean>(ANY_USER, targets)) return true;
    if (auth.mustChangePassword) throw forbidden('password.mustChange');

    const platformOnly = this.reflector.getAllAndOverride<boolean>(PLATFORM_ONLY, targets) ?? false;
    if (platformOnly !== auth.isPlatformAdmin) {
      // Admins on company routes and company users on platform routes: pretend the route is absent.
      throw platformOnly ? notFound() : forbidden('platform_admin');
    }

    const required = this.reflector.getAllAndOverride<Permission[]>(REQUIRED_PERMISSIONS, targets) ?? [];
    if (required.some((p) => !auth.permissions.has(p))) throw forbidden();
    return true;
  }
}
