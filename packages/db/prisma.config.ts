import { defineConfig } from 'prisma/config';

// Prisma 7 does not load .env by itself; the repo keeps a single .env at the root.
try {
  process.loadEnvFile('../../.env');
} catch {
  // CI / production: variables come from the environment.
}

/**
 * The CLI (migrate, studio) connects as the MIGRATOR user. The running app uses DATABASE_URL
 * (data-only user) through the driver adapter in src/client.ts — never this URL.
 * PRISMA_MIGRATE_URL lets the test setup point migrations at the test database.
 */
export default defineConfig({
  schema: 'prisma/schema.prisma',
  datasource: {
    url: process.env.PRISMA_MIGRATE_URL ?? process.env.MIGRATE_DATABASE_URL ?? '',
  },
  migrations: {
    path: 'prisma/migrations',
    seed: 'node dist/seed.js',
  },
});
