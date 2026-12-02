/**
 * Development seed: creates the first platform administrator with the username from
 * PLATFORM_ADMIN_USERNAME (default `admin`; pick something less guessable outside a laptop) and the
 * password from PLATFORM_ADMIN_PASSWORD. Only the Argon2id hash is stored; nothing is printed.
 *
 * Usage: pnpm db:seed
 */
import argon2 from 'argon2';
import { createPrismaClient } from './client.js';

const required = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
};

/** Same parameters as the API (apps/api/src/auth/password.ts). */
const ARGON2 = { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

async function main(): Promise<void> {
  const db = createPrismaClient(required('DATABASE_URL'));
  const password = required('PLATFORM_ADMIN_PASSWORD');
  if (password.length < 10) throw new Error('PLATFORM_ADMIN_PASSWORD must be at least 10 characters');
  const email = process.env.PLATFORM_ADMIN_EMAIL?.toLowerCase() || null;
  const name = process.env.PLATFORM_ADMIN_NAME ?? 'Platform admin';
  const username = (process.env.PLATFORM_ADMIN_USERNAME || 'admin').toLowerCase();
  // Same rule as usernames created in the app (packages/shared usernameSchema).
  if (!/^[a-z0-9._-]{3,40}$/.test(username)) {
    throw new Error('PLATFORM_ADMIN_USERNAME: 3-40 characters, a-z 0-9 . _ - only');
  }

  try {
    const existing = await db.user.findUnique({ where: { username } });
    if (existing?.passwordHash) {
      console.log('Platform admin already exists — nothing to do.');
      return;
    }
    const passwordHash = await argon2.hash(password, ARGON2);
    if (existing) {
      await db.user.update({ where: { id: existing.id }, data: { passwordHash, status: 'ACTIVE' } });
    } else {
      await db.user.create({
        data: { email, name, username, isPlatformAdmin: true, status: 'ACTIVE', passwordHash },
      });
    }
    console.log(`Platform admin ready: sign in with username "${username}" and PLATFORM_ADMIN_PASSWORD.`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
