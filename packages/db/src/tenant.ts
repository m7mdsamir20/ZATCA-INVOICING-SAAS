import type { PrismaClient } from './generated/prisma/client.js';

/**
 * Models that carry `tenantId`. Every new tenant-owned model MUST be added here — a model that is
 * missing is rejected by the scoped client, so forgetting fails loudly instead of leaking data.
 */
export const TENANT_MODELS = new Set<string>([
  'Role',
  'RolePermission',
  'User',
  'TaxRate',
  'BankAccount',
  'CompanyLogo',
  'EgsUnit',
  'Customer',
  'Project',
  'PurchaseOrder',
  'Document',
  'DocumentLine',
  'NumberSeries',
  'Receipt',
  'SupportTicket',
  'SupportMessage',
  'AuditLog',
]);

const WHERE_OPS = new Set([
  'findUnique',
  'findUniqueOrThrow',
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
  'update',
  'updateMany',
  'delete',
  'deleteMany',
]);

export class TenantScopeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TenantScopeError';
  }
}

type Args = Record<string, unknown> & {
  where?: Record<string, unknown>;
  data?: unknown;
  create?: Record<string, unknown>;
  update?: Record<string, unknown>;
};

function withTenantData(data: unknown, tenantId: string, model: string): Record<string, unknown> {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new TenantScopeError(`${model}: expected an object for data`);
  }
  const record = data as Record<string, unknown>;
  if ('tenantId' in record && record.tenantId !== tenantId) {
    throw new TenantScopeError(`${model}: data.tenantId does not match the current tenant`);
  }
  if ('tenant' in record) {
    throw new TenantScopeError(`${model}: connect the tenant through the scoped client, not data.tenant`);
  }
  return { ...record, tenantId };
}

function rejectTenantChange(data: unknown, model: string): void {
  if (data && typeof data === 'object' && ('tenantId' in data || 'tenant' in data)) {
    throw new TenantScopeError(`${model}: tenantId cannot be changed`);
  }
}

/**
 * Returns a client whose top-level queries are confined to one tenant:
 *  - reads / updates / deletes get `tenantId` added to `where`
 *  - creates get `tenantId` forced into `data`
 *  - the Tenant model itself is reachable only by its own id
 *  - any model not in TENANT_MODELS is refused
 *
 * Nested writes (e.g. creating RolePermission inside role.create) are NOT rewritten by Prisma
 * extensions: they must pass `tenantId` explicitly (the schema makes it required, so TypeScript
 * enforces this).
 */
export function forTenant(base: PrismaClient, tenantId: string) {
  if (typeof tenantId !== 'string' || tenantId.length === 0) {
    throw new TenantScopeError('forTenant() requires a tenantId');
  }

  return base.$extends({
    name: 'tenant-scope',
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          const a = { ...(args as Args) };

          if (model === 'Tenant') {
            if (!['findUnique', 'findUniqueOrThrow', 'findFirst', 'findFirstOrThrow', 'update'].includes(operation)) {
              throw new TenantScopeError(`Tenant.${operation} is not allowed on a scoped client`);
            }
            if (operation === 'update') rejectTenantChange(a.data, model);
            a.where = { ...(a.where ?? {}), id: tenantId };
            return query(a);
          }

          if (!TENANT_MODELS.has(model)) {
            throw new TenantScopeError(`${model} is not a tenant model; use the platform client explicitly`);
          }

          if (WHERE_OPS.has(operation)) {
            a.where = { ...(a.where ?? {}), tenantId };
            if (operation.startsWith('update')) rejectTenantChange(a.data, model);
            return query(a);
          }

          switch (operation) {
            case 'create':
              a.data = withTenantData(a.data, tenantId, model);
              return query(a);
            case 'createMany': {
              const rows = Array.isArray(a.data) ? a.data : [a.data];
              a.data = rows.map((row) => withTenantData(row, tenantId, model));
              return query(a);
            }
            case 'upsert':
              a.where = { ...(a.where ?? {}), tenantId };
              a.create = withTenantData(a.create, tenantId, model);
              rejectTenantChange(a.update, model);
              return query(a);
            default:
              throw new TenantScopeError(`${model}.${operation} is not supported on a scoped client`);
          }
        },
      },
    },
  });
}

export type TenantDb = ReturnType<typeof forTenant>;
