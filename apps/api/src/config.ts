import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().min(1),
  APP_ORIGIN: z.url(),
  API_PORT: z.coerce.number().int().default(4000),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(72).default(12),
  SMTP_HOST: z.string().min(1),
  SMTP_PORT: z.coerce.number().int(),
  MAIL_FROM: z.string().min(3),
});

export type AppConfig = z.infer<typeof schema> & { isProduction: boolean; cookieName: string };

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
  };
}

export const CONFIG = Symbol('CONFIG');
