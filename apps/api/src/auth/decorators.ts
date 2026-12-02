import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Permission } from '@zatca/shared';
import type { FastifyRequest } from 'fastify';
import { forbidden, unauthorized } from '../common/errors.js';
import type { AuthContext, TenantAuth } from './auth.types.js';

export const IS_PUBLIC = 'auth:public';
export const PLATFORM_ONLY = 'auth:platform';
export const REQUIRED_PERMISSIONS = 'auth:permissions';

/** No session required (login, set-password, health). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Platform administrators only — company users get 404, not 403, so the area is invisible. */
export const PlatformOnly = () => SetMetadata(PLATFORM_ONLY, true);

/** Any signed-in user, platform admin or company user (e.g. GET /auth/me). */
export const ANY_USER = 'auth:any';
export const AnyUser = () => SetMetadata(ANY_USER, true);

/** Company user holding ALL of the listed permissions. */
export const RequirePermissions = (...permissions: Permission[]) => SetMetadata(REQUIRED_PERMISSIONS, permissions);

export const Auth = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthContext => {
  const auth = ctx.switchToHttp().getRequest<FastifyRequest>().auth;
  if (!auth) throw unauthorized();
  return auth;
});

/** Same as @Auth() but guarantees a company user (tenantId set). */
export const Tenant = createParamDecorator((_: unknown, ctx: ExecutionContext): TenantAuth => {
  const auth = ctx.switchToHttp().getRequest<FastifyRequest>().auth;
  if (!auth) throw unauthorized();
  if (!auth.tenantId) throw forbidden();
  return auth as TenantAuth;
});
