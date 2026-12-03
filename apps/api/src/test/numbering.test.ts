import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, createCompany, createPlatformAdmin, createTestContext, login, randomPrefix, testPassword, unique, type TestCompany, type TestContext } from './helpers.js';

let ctx: TestContext;
let a: TestCompany;
let b: TestCompany;

beforeAll(async () => {
  ctx = await createTestContext();
  const admin = await createPlatformAdmin(ctx);
  a = await createCompany(ctx, admin.cookie);
  b = await createCompany(ctx, admin.cookie);
});
afterAll(async () => {
  await ctx.close();
});

const setNumbering = (co: TestCompany, body: Record<string, unknown>, cookie = co.managerCookie) =>
  call(ctx, 'PUT', '/api/company/profile/numbering', { cookie, body });

describe('invoice code (set by the company manager)', () => {
  it('is 2-6 Latin letters or digits, stored upper-case, with a first number', async () => {
    for (const bad of ['', 'R', 'TOOLONG7', 'ر ي ض', 'RY-D']) {
      const res = await setNumbering(a, { invoicePrefix: bad });
      expect(res.status, bad).toBe(400);
      expect(res.body.fields).toMatchObject({ invoicePrefix: 'invoicePrefix.invalid' });
    }
    expect((await setNumbering(a, { invoicePrefix: 'INV', invoiceNumberStart: 0 })).status).toBe(400);

    const prefix = randomPrefix();
    expect((await setNumbering(a, { invoicePrefix: ` ${prefix.toLowerCase()} `, invoiceNumberStart: 155 })).status).toBe(204);
    const profile = (await call(ctx, 'GET', '/api/company/profile', { cookie: a.managerCookie })).body;
    expect(profile).toMatchObject({ invoicePrefix: prefix, invoiceNumberStart: 155, numberingLocked: false });

    // Another company may use the same code: numbers are per company.
    expect((await setNumbering(b, { invoicePrefix: prefix })).status).toBe(204);
  });

  it('needs the settings permission', async () => {
    const roles = (await call(ctx, 'GET', '/api/company/roles', { cookie: a.managerCookie })).body as { id: string; key: string }[];
    const username = `acc-${unique()}`;
    const password = testPassword();
    await call(ctx, 'POST', '/api/company/users', {
      cookie: a.managerCookie,
      body: { name: 'accountant', username, password, roleId: roles.find((r) => r.key === 'reviewer')!.id },
    });
    const cookie = await login(ctx, username, password);
    expect((await setNumbering(a, { invoicePrefix: 'ABC' }, cookie)).status).toBe(403);
  });
});
