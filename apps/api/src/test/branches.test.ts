import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { branchBody, call, createCompany, createPlatformAdmin, createTestContext, randomPrefix, type TestCompany, type TestContext } from './helpers.js';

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

describe('branch invoice prefix', () => {
  it('is required, 2-6 Latin letters or digits, and stored upper-case', async () => {
    const { invoicePrefix: _, ...withoutPrefix } = branchBody('NP');
    const missing = await call(ctx, 'POST', '/api/company/branches', { cookie: a.managerCookie, body: withoutPrefix });
    expect(missing.status).toBe(400);
    expect(missing.body.fields).toHaveProperty('invoicePrefix');

    for (const bad of ['R', 'TOOLONG7', 'ر ي ض', 'RY-D']) {
      const res = await call(ctx, 'POST', '/api/company/branches', { cookie: a.managerCookie, body: { ...branchBody('X'), invoicePrefix: bad } });
      expect(res.status, bad).toBe(400);
      expect(res.body.fields).toMatchObject({ invoicePrefix: 'invoicePrefix.invalid' });
    }

    const prefix = randomPrefix();
    const created = await call(ctx, 'POST', '/api/company/branches', { cookie: a.managerCookie, body: { ...branchBody('OK'), invoicePrefix: ` ${prefix.toLowerCase()} ` } });
    expect(created.status).toBe(201);
    const got = await call(ctx, 'GET', `/api/company/branches/${created.body.id}`, { cookie: a.managerCookie });
    expect(got.body.invoicePrefix).toBe(prefix);
  });

  it('cannot repeat within a company, on create or edit, but another company may use it', async () => {
    const prefix = randomPrefix();
    const first = await call(ctx, 'POST', '/api/company/branches', { cookie: a.managerCookie, body: { ...branchBody('A1'), invoicePrefix: prefix } });
    expect(first.status).toBe(201);

    const dup = await call(ctx, 'POST', '/api/company/branches', { cookie: a.managerCookie, body: { ...branchBody('A2'), invoicePrefix: prefix.toLowerCase() } });
    expect(dup.status).toBe(409);
    expect(dup.body.error).toBe('invoicePrefix.taken');

    const second = (await call(ctx, 'POST', '/api/company/branches', { cookie: a.managerCookie, body: branchBody('A3') })).body.id;
    const edit = await call(ctx, 'PUT', `/api/company/branches/${second}`, { cookie: a.managerCookie, body: { ...branchBody('A3'), invoicePrefix: prefix } });
    expect(edit.status).toBe(409);

    // Saving a branch with its own prefix is fine.
    const same = await call(ctx, 'PUT', `/api/company/branches/${first.body.id}`, { cookie: a.managerCookie, body: { ...branchBody('A1'), invoicePrefix: prefix } });
    expect(same.status).toBe(204);

    const other = await call(ctx, 'POST', '/api/company/branches', { cookie: b.managerCookie, body: { ...branchBody('B1'), invoicePrefix: prefix } });
    expect(other.status).toBe(201);
  });
});
