import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().min(1),
  APP_ORIGIN: z.url(),
  API_PORT: z.coerce.number().int().default(4000),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(72).default(12),
  /** Absolute session lifetime: sign in again after this many days, however active (SECURITY.md L2). */
  SESSION_MAX_DAYS: z.coerce.number().int().min(1).max(30).default(7),
  /** AES-256 key (base64 of 32 random bytes) for secrets stored in the database. */
  DATA_ENCRYPTION_KEY: z
    .string()
    .refine((v) => Buffer.from(v, 'base64').length === 32, 'must be 32 bytes, base64'),
});

export type AppConfig = z.infer<typeof schema> & { isProduction: boolean; cookieName: string; mfaCookieName: string };

/** Validates the environment once at startup — the app refuses to boot with a bad config. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(`Invalid environment: ${fields}`);
  }
  const isProduction = parsed.data.NODE_ENV === 'production';
  return {
    ...parsed.data,
    isProduction,
    // __Host- prefix: Secure, path=/, no Domain — the browser refuses it otherwise (production only).
    cookieName: isProduction ? '__Host-sid' : 'sid',
    /** Holds the step between the password and the second factor (5 minutes). */
    mfaCookieName: isProduction ? '__Host-mfa' : 'mfa',
  };
}

export const CONFIG = Symbol('CONFIG');
