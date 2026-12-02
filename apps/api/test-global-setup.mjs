import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/**
 * Brings the test database up to the latest migration (non-destructive `migrate deploy`).
 * Tests never depend on an empty database: every test creates its own data with random names.
 */
export default function setup() {
  try {
    process.loadEnvFile(fileURLToPath(new URL('../../.env', import.meta.url)));
  } catch {
    // CI provides the variables directly.
  }
  const url = process.env.TEST_MIGRATE_DATABASE_URL;
  if (!url || !url.includes('_test')) {
    throw new Error('TEST_MIGRATE_DATABASE_URL must point at a *_test database');
  }
  execSync('npx prisma migrate deploy', {
    cwd: fileURLToPath(new URL('../../packages/db', import.meta.url)),
    env: { ...process.env, PRISMA_MIGRATE_URL: url },
    stdio: 'pipe',
  });
}
