import type { Permission } from '@zatca/shared';

/** The authenticated caller, resolved from the session cookie on every request. */
export interface AuthContext {
  sessionId: string;
  userId: string;
  isPlatformAdmin: boolean;
  /** null for platform administrators. */
  tenantId: string | null;
  roleId: string | null;
  roleKey: string | null;
  permissions: ReadonlySet<Permission>;
  /** Branches the user may work in. Owners get every branch of the company. */
  branchIds: readonly string[];
  /** Must pick a new password before anything else (set by the platform admin, SECURITY.md M3). */
  mustChangePassword: boolean;
  ip: string;
}

/** A company user — tenantId is guaranteed. */
export interface TenantAuth extends AuthContext {
  tenantId: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    auth?: AuthContext;
  }
}
