import { randomBytes, randomInt } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { createPrismaClient, type RawPrismaClient } from '@zatca/db';
import { createApp } from '../app.js';
import { hashPassword } from '../auth/password.js';
import { Mailer, type OutgoingMail } from '../common/mail.service.js';
import { loadConfig } from '../config.js';

export const ORIGIN = 'http://localhost:3000';

export class FakeMailer extends Mailer {
  readonly sent: OutgoingMail[] = [];
  async send(mail: OutgoingMail): Promise<void> {
    this.sent.push(mail);
  }
  /** The token from the most recent set-password link sent to `to`. */
  tokenFor(to: string): string {
    const mail = [...this.sent].reverse().find((m) => m.to === to);
    const match = mail?.text.match(/#token=([A-Za-z0-9_-]+)/);
    if (!match?.[1]) throw new Error(`no set-password mail for ${to}`);
    return match[1];
  }
}

export interface TestContext {
  app: NestFastifyApplication;
  mailer: FakeMailer;
  db: RawPrismaClient;
  close(): Promise<void>;
}

export async function createTestContext(): Promise<TestContext> {
  try {
    process.loadEnvFile(new URL('../../../../.env', import.meta.url));
  } catch {
    // CI
  }
  const testUrl = process.env.TEST_DATABASE_URL;
  if (!testUrl?.includes('_test')) throw new Error('TEST_DATABASE_URL must point at a *_test database');

  const config = loadConfig({ ...process.env, NODE_ENV: 'test', DATABASE_URL: testUrl, APP_ORIGIN: ORIGIN });
  const mailer = new FakeMailer();
  const app = await createApp(config, { mailer });
  await app.getHttpAdapter().getInstance().ready();
  const db = createPrismaClient(testUrl);
  return {
    app,
    mailer,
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
  cookie?: string;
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
  const raw = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  return {
    status: res.statusCode,
    body: res.body ? safeJson(res.body) : undefined,
    ...(raw ? { cookie: raw.split(';')[0] } : {}),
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
  if (res.status !== 204 || !res.cookie) throw new Error(`login failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.cookie;
}

/** Creates an ACTIVE platform admin directly in the database (test-only credentials). */
export async function createPlatformAdmin(ctx: TestContext): Promise<{ cookie: string }> {
  const id = unique();
  const password = testPassword();
  await ctx.db.user.create({
    data: {
      name: 'Test admin',
      username: `admin-${id}`,
      email: `admin-${id}@example.test`,
      isPlatformAdmin: true,
      status: 'ACTIVE',
      passwordHash: await hashPassword(password),
    },
  });
  return { cookie: await login(ctx, `admin-${id}`, password) };
}

/** Accepts the latest invite sent to `email` and logs in. */
export async function acceptInvite(ctx: TestContext, email: string, username: string): Promise<string> {
  const password = testPassword();
  const res = await call(ctx, 'POST', '/api/auth/set-password', {
    body: { token: ctx.mailer.tokenFor(email), password },
  });
  if (res.status !== 204) throw new Error(`set-password failed: ${res.status} ${JSON.stringify(res.body)}`);
  return login(ctx, username, password);
}

export interface TestCompany {
  id: string;
  managerCookie: string;
  managerUsername: string;
}

export async function createCompany(ctx: TestContext, adminCookie: string): Promise<TestCompany> {
  const id = unique();
  const managerUsername = `mgr-${id}`;
  const email = `${managerUsername}@example.test`;
  const res = await call(ctx, 'POST', '/api/platform/companies', {
    cookie: adminCookie,
    body: {
      nameAr: `شركة اختبار ${id}`,
      nameEn: `Test Co ${id}`,
      vatNumber: '300000000000003',
      crNumber: '1010101010',
      subscriptionStart: '2026-01-01',
      subscriptionEnd: '2099-12-31',
      manager: { name: 'مدير اختبار', username: managerUsername, email },
    },
  });
  if (res.status !== 201) throw new Error(`create company failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { id: res.body.id, managerUsername, managerCookie: await acceptInvite(ctx, email, managerUsername) };
}

export const branchBody = (name: string) => ({
  nameAr: `فرع ${name}`,
  nameEn: `Branch ${name}`,
  city: 'الرياض',
  buildingNumber: '1234',
  postalCode: '12345',
});
