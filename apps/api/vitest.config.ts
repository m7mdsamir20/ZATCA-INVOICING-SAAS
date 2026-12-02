import { defineConfig } from 'vitest/config';

/**
 * Tests run against the tsc output (dist/), because NestJS dependency injection needs the decorator
 * metadata that only tsc emits. `pnpm test` compiles first.
 * They use a real MariaDB database (zatca_test), migrated (never wiped) before each run.
 */
export default defineConfig({
  test: {
    include: ['dist/**/*.test.js'],
    globalSetup: ['./test-global-setup.mjs'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
});
