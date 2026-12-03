import { HttpStatus } from '@nestjs/common';
import { isPermission, OWNER_ROLE_KEY, PERMISSIONS, type Permission } from '@zatca/shared';
import type { TenantAuth } from '../auth/auth.types.js';
import { ApiError } from '../common/errors.js';

/**
 * Delegation rule for user and role management (SECURITY.md H1/H2):
 * nobody hands out, or takes over, more than they hold themselves.
 *  - only a company manager (owner role) grants the owner role or touches a manager's account
 *  - anyone else may grant a role only if every permission in it is one of their own
 *  - they may edit, disable or reset the password of a user only if that user has no permission
 *    the actor lacks (otherwise a password reset would be an account takeover)
 * The owner holds every permission, so for them every check passes.
 */

type RoleLike = { key: string | null; permissions: { permission: string }[] };
type UserLike = { role: RoleLike | null };

export const isOwner = (auth: TenantAuth) => auth.roleKey === OWNER_ROLE_KEY;

/** Effective permissions of a role (the owner role always has all of them). */
export function permissionsOf(role: RoleLike): Permission[] {
  return role.key === OWNER_ROLE_KEY ? [...PERMISSIONS] : role.permissions.map((p) => p.permission).filter(isPermission);
}

export const holdsAll = (auth: TenantAuth, permissions: readonly string[]) =>
  permissions.every((p) => isPermission(p) && auth.permissions.has(p));

export function canGrantRole(auth: TenantAuth, role: RoleLike): boolean {
  if (role.key === OWNER_ROLE_KEY) return isOwner(auth);
  return holdsAll(auth, permissionsOf(role));
}

export function canManageUser(auth: TenantAuth, user: UserLike): boolean {
  if (isOwner(auth)) return true;
  return !user.role || canGrantRole(auth, user.role);
}

/** 403 carrying a field error, so the form shows the reason next to the input. */
export const forbiddenField = (field: string, key: string) => new ApiError(HttpStatus.FORBIDDEN, 'forbidden', { [field]: key });
