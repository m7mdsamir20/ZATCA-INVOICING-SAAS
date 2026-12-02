import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from './generated/prisma/client.js';

/**
 * Builds the raw Prisma client on the MariaDB driver adapter.
 *
 * IMPORTANT: the raw client is NOT tenant-aware. Business modules must use `forTenant()` from
 * ./tenant.ts. Only authentication, platform administration and the seed touch the raw client.
 */
export function createPrismaClient(databaseUrl: string, options: { log?: boolean } = {}): PrismaClient {
  if (!databaseUrl) throw new Error('DATABASE_URL is not set');
  return new PrismaClient({
    adapter: new PrismaMariaDb(databaseUrl),
    log: options.log ? ['warn', 'error'] : ['error'],
  });
}

export type RawPrismaClient = PrismaClient;
