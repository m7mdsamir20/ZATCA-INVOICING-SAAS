import { randomBytes, randomInt } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { createPrismaClient, type RawPrismaClient } from '@zatca/db';
import { createApp } from '../app.js';
import { hashPassword } from '../auth/password.js';
import { currentStep, generateTotpSecret, totpCode } from '../auth/totp.js';
import { SecretBox } from '../common/secret-box.js';
import { loadConfig } from '../config.js';

export const ORIGIN = 'http://localhost:3000';

export interface TestContext {
  app: NestFastifyApplication;
  db: RawPrismaClient;
  close(): Promise<void>;
}

export async function createTestContext(env: Record<string, string> = {}): Promise<TestContext> {
  try {
    process.loadEnvFile(new URL('../../../../.env', import.meta.url));
  } catch {
    // CI
  }
  const testUrl = process.env.TEST_DATABASE_URL;
  if (!testUrl?.includes('_test')) throw new Error('TEST_DATABASE_URL must point at a *_test database');

  const config = loadConfig({ ...process.env, ZATCA_ENV: 'sandbox', ...env, NODE_ENV: 'test', DATABASE_URL: testUrl, APP_ORIGIN: ORIGIN });
  const app = await createApp(config);
  await app.getHttpAdapter().getInstance().ready();
  const db = createPrismaClient(testUrl);
  return {
    app,
    db,
    async close() {
      await app.close();
      await db.$disconnect();
    },
  };
}

export const unique = () => randomBytes(4).toString('hex');
export const testPassword = () => `T3st-${randomBytes(12).toString('base64url')}`;
/** Each call looks like a different client, so the per-IP credential limiter stays out of the way. */
const randomIp = () => `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`;

export interface Res {
  status: number;
  // Tests assert on arbitrary response shapes; typing every body would only add noise.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
  /** The first cookie the response set with a value (cleared cookies are skipped). */
  cookie?: string;
  /** Every cookie the response set, by name ('' = cleared). */
  cookies: Record<string, string>;
}

export async function call(
  ctx: TestContext,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  options: { cookie?: string; body?: unknown; origin?: string | null; ip?: string } = {},
): Promise<Res> {
  const headers: Record<string, string> = {};
  if (options.origin !== null) headers.origin = options.origin ?? ORIGIN;
  if (options.cookie) headers.cookie = options.cookie;
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  const res = await ctx.app.inject({
    method,
    url,
    headers,
    remoteAddress: options.ip ?? randomIp(),
    ...(options.body !== undefined ? { payload: JSON.stringify(options.body) } : {}),
  });
  const setCookie = res.headers['set-cookie'];
  const pairs = (Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : []).map((c) => c.split(';')[0]!);
  const cookies = Object.fromEntries(pairs.map((p) => [p.slice(0, p.indexOf('=')), p.slice(p.indexOf('=') + 1)]));
  const first = pairs.find((p) => !p.endsWith('='));
  return {
    status: res.statusCode,
    body: res.body ? safeJson(res.body) : undefined,
    cookies,
    ...(first ? { cookie: first } : {}),
  };
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export async function login(ctx: TestContext, loginName: string, password: string): Promise<string> {
  const res = await call(ctx, 'POST', '/api/auth/login', { body: { login: loginName, password } });
  if (res.status !== 200 || res.body?.next !== 'done' || !res.cookie) {
    throw new Error(`login failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return res.cookie;
}

/** Password step of a 2FA sign-in: returns the `mfa=` cookie and what comes next. */
export async function startMfaLogin(ctx: TestContext, loginName: string, password: string, ip?: string) {
  const res = await call(ctx, 'POST', '/api/auth/login', { body: { login: loginName, password }, ...(ip ? { ip } : {}) });
  if (res.status !== 200 || !res.cookies.mfa) throw new Error(`2FA login failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { mfaCookie: `mfa=${res.cookies.mfa}`, next: res.body.next as 'totp' | 'enroll' };
}

/** A valid authenticator code `offset` steps from now (1 = the next 30 seconds). */
export const codeFor = (secret: string, offset = 0) => totpCode(secret, currentStep() + offset);

/**
 * Creates an ACTIVE platform admin directly in the database (test-only credentials). With
 * `enrolled` (default) the authenticator is already set up and the admin is signed in.
 */
export async function createPlatformAdmin(ctx: TestContext): Promise<{ cookie: string; username: string; password: string; secret: string; id: string }>;
export async function createPlatformAdmin(ctx: TestContext, options: { enrolled: false }): Promise<{ username: string; password: string; id: string }>;
export async function createPlatformAdmin(ctx: TestContext, options: { enrolled?: boolean } = {}) {
  const id = unique();
  const username = `admin-${id}`;
  const password = testPassword();
  const user = await ctx.db.user.create({
    data: {
      name: 'Test admin',
      username,
      email: `admin-${id}@example.test`,
      isPlatformAdmin: true,
      status: 'ACTIVE',
      passwordHash: await hashPassword(password),
    },
  });
  if (options.enrolled === false) return { username, password, id: user.id };

  const secret = generateTotpSecret();
  await ctx.db.user.update({
    where: { id: user.id },
    data: { totpSecretEnc: ctx.app.get(SecretBox).seal(secret, `totp:${user.id}`), totpEnabledAt: new Date() },
  });
  const { mfaCookie } = await startMfaLogin(ctx, username, password);
  const res = await call(ctx, 'POST', '/api/auth/login/totp', { cookie: mfaCookie, body: { code: codeFor(secret) } });
  if (res.status !== 200 || !res.cookies.sid) throw new Error(`2FA failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { cookie: `sid=${res.cookies.sid}`, username, password, secret, id: user.id };
}

export interface TestCompany {
  id: string;
  managerCookie: string;
  managerUsername: string;
  managerEmail: string;
  managerPassword: string;
}

export async function createCompany(ctx: TestContext, adminCookie: string): Promise<TestCompany> {
  const id = unique();
  const managerUsername = `mgr-${id}`;
  const password = testPassword();
  const res = await call(ctx, 'POST', '/api/platform/companies', {
    cookie: adminCookie,
    body: {
      nameAr: `شركة اختبار ${id}`,
      nameEn: `Test Co ${id}`,
      vatNumber: '300000000000003',
      crNumber: '1010101010',
      subscriptionStart: '2026-01-01',
      subscriptionEnd: '2099-12-31',
      manager: { name: 'مدير اختبار', username: managerUsername, email: `${managerUsername}@example.test`, password },
    },
  });
  if (res.status !== 201) throw new Error(`create company failed: ${res.status} ${JSON.stringify(res.body)}`);
  // The platform admin chose that password: like a real manager, replace it at first sign-in.
  const managerCookie = await login(ctx, managerUsername, password);
  const own = testPassword();
  const changed = await call(ctx, 'POST', '/api/auth/change-password', {
    cookie: managerCookie,
    body: { currentPassword: password, newPassword: own },
  });
  if (changed.status !== 204) throw new Error(`manager password change failed: ${changed.status}`);
  return {
    id: res.body.id,
    managerUsername,
    managerEmail: `${managerUsername}@example.test`,
    managerPassword: own,
    managerCookie,
  };
}

/** A random invoice code (prefix), so tests never depend on each other's numbers. */
export const randomPrefix = () => `T${randomBytes(4).toString('hex').slice(0, 5).toUpperCase()}`;

/** A full national address, as ZATCA requires for the seller. */
export const companyAddress = {
  city: 'الرياض',
  district: 'حي الاختبار',
  street: 'شارع الاختبار',
  buildingNumber: '1234',
  postalCode: '12345',
};

/**
 * Completes a new company like its manager would: the national address (unless `address: false`, or
 * a partial one) and the invoice code (unless `prefix: null`).
 */
export async function completeCompany(
  ctx: TestContext,
  co: TestCompany,
  options: { address?: Record<string, string> | false; prefix?: string | null } = {},
): Promise<void> {
  const profile = (await call(ctx, 'GET', '/api/company/profile', { cookie: co.managerCookie })).body;
  if (options.address !== false) {
    const res = await call(ctx, 'PUT', '/api/company/profile', {
      cookie: co.managerCookie,
      body: { nameAr: profile.nameAr, nameEn: profile.nameEn, crNumber: profile.crNumber, ...(options.address ?? companyAddress) },
    });
    if (res.status !== 204) throw new Error(`company profile failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  if (options.prefix !== null) {
    const res = await call(ctx, 'PUT', '/api/company/profile/numbering', {
      cookie: co.managerCookie,
      body: { invoicePrefix: options.prefix ?? randomPrefix() },
    });
    if (res.status !== 204) throw new Error(`invoice numbering failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
}
