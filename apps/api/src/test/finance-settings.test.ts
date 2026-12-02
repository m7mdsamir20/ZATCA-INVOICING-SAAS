import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { riyadhToday } from '../company/tax-rates.controller.js';
import {
  branchBody,
  call,
  createCompany,
  createPlatformAdmin,
  createTestContext,
  login,
  testPassword,
  unique,
  type TestCompany,
  type TestContext,
} from './helpers.js';

let ctx: TestContext;
let a: TestCompany;
let b: TestCompany;

/** Structurally valid test IBANs (checksums computed), not real accounts. */
const IBAN_1 = 'SA0380000000608010167519';
const IBAN_2 = 'SA4420000001234567891234';

const bank = (iban: string, extra: Record<string, unknown> = {}) => ({
  bankName: 'بنك تجريبي',
  accountName: 'حساب الشركة',
  iban,
  accountNumber: '608010167519',
  ...extra,
});

/** Date `days` from today in Riyadh, as YYYY-MM-DD. */
const dayFromToday = (days: number) => {
  const d = new Date(`${riyadhToday()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

beforeAll(async () => {
  ctx = await createTestContext();
  const admin = await createPlatformAdmin(ctx);
  a = await createCompany(ctx, admin.cookie);
  b = await createCompany(ctx, admin.cookie);
});
afterAll(async () => {
  await ctx.close();
});

describe('bank accounts', () => {
  it('creates, lists and updates an account; the IBAN is normalised', async () => {
    const created = await call(ctx, 'POST', '/api/company/bank-accounts', {
      cookie: a.managerCookie,
      body: bank('sa03 8000 0000 6080 1016 7519'),
    });
    expect(created.status).toBe(201);
    const list = (await call(ctx, 'GET', '/api/company/bank-accounts', { cookie: a.managerCookie })).body;
    expect(list).toHaveLength(1);
    expect(list[0].iban).toBe(IBAN_1);
    expect(list[0].isActive).toBe(true);

    const updated = await call(ctx, 'PUT', `/api/company/bank-accounts/${created.body.id}`, {
      cookie: a.managerCookie,
      body: bank(IBAN_1, { accountName: 'الحساب الجاري', accountNumber: '', isActive: false }),
    });
    expect(updated.status).toBe(204);
    const after = (await call(ctx, 'GET', '/api/company/bank-accounts', { cookie: a.managerCookie })).body[0];
    expect(after).toMatchObject({ accountName: 'الحساب الجاري', accountNumber: null, isActive: false });
  });

  it('rejects an invalid IBAN and a duplicate IBAN within the same company', async () => {
    const bad = await call(ctx, 'POST', '/api/company/bank-accounts', {
      cookie: a.managerCookie,
      body: bank('SA0480000000608010167519'),
    });
    expect(bad.status).toBe(400);
    expect(bad.body.fields.iban).toBe('iban.invalid');

    const dup = await call(ctx, 'POST', '/api/company/bank-accounts', { cookie: a.managerCookie, body: bank(IBAN_1) });
    expect(dup.status).toBe(409);
    expect(dup.body.error).toBe('iban.taken');

    // Another company may hold the same IBAN in its own records.
    const other = await call(ctx, 'POST', '/api/company/bank-accounts', { cookie: b.managerCookie, body: bank(IBAN_1) });
    expect(other.status).toBe(201);
  });

  it('is isolated per company (404, not 403)', async () => {
    const own = await call(ctx, 'POST', '/api/company/bank-accounts', { cookie: a.managerCookie, body: bank(IBAN_2) });
    const res = await call(ctx, 'PUT', `/api/company/bank-accounts/${own.body.id}`, {
      cookie: b.managerCookie,
      body: bank(IBAN_2, { bankName: 'hijack' }),
    });
    expect(res.status).toBe(404);
    const listB = (await call(ctx, 'GET', '/api/company/bank-accounts', { cookie: b.managerCookie })).body;
    expect(listB.map((x: { id: string }) => x.id)).not.toContain(own.body.id);
  });
});

describe('VAT rates', () => {
  it('starts every company with 15% from 2020-07-01 as the current rate', async () => {
    const rates = (await call(ctx, 'GET', '/api/company/tax-rates', { cookie: a.managerCookie })).body;
    expect(rates).toEqual([expect.objectContaining({ ratePercent: '15.00', effectiveFrom: '2020-07-01', state: 'current' })]);
  });

  it('adds a scheduled rate, refuses a second rate on the same date, and deletes only future rates', async () => {
    const future = dayFromToday(30);
    const added = await call(ctx, 'POST', '/api/company/tax-rates', {
      cookie: a.managerCookie,
      body: { ratePercent: '17.5', effectiveFrom: future },
    });
    expect(added.status).toBe(201);

    const same = await call(ctx, 'POST', '/api/company/tax-rates', {
      cookie: a.managerCookie,
      body: { ratePercent: '16', effectiveFrom: future },
    });
    expect(same.status).toBe(400);
    expect(same.body.fields.effectiveFrom).toBe('taxRate.dateTaken');

    const rates = (await call(ctx, 'GET', '/api/company/tax-rates', { cookie: a.managerCookie })).body;
    expect(rates.map((r: { state: string; ratePercent: string }) => [r.ratePercent, r.state])).toEqual([
      ['17.50', 'scheduled'],
      ['15.00', 'current'],
    ]);

    const inEffect = rates.find((r: { state: string }) => r.state === 'current');
    const refused = await call(ctx, 'DELETE', `/api/company/tax-rates/${inEffect.id}`, { cookie: a.managerCookie });
    expect(refused.status).toBe(409);
    expect(refused.body.error).toBe('taxRate.alreadyEffective');

    expect((await call(ctx, 'DELETE', `/api/company/tax-rates/${added.body.id}`, { cookie: a.managerCookie })).status).toBe(204);
  });

  it('marks older rates as past once a newer one is in effect', async () => {
    const added = await call(ctx, 'POST', '/api/company/tax-rates', {
      cookie: b.managerCookie,
      body: { ratePercent: '15', effectiveFrom: dayFromToday(-1) },
    });
    expect(added.status).toBe(201);
    const states = (await call(ctx, 'GET', '/api/company/tax-rates', { cookie: b.managerCookie })).body.map(
      (r: { state: string }) => r.state,
    );
    expect(states).toEqual(['current', 'past']);
  });

  it('validates the rate', async () => {
    const res = await call(ctx, 'POST', '/api/company/tax-rates', {
      cookie: a.managerCookie,
      body: { ratePercent: '150', effectiveFrom: dayFromToday(10) },
    });
    expect(res.status).toBe(400);
    expect(res.body.fields.ratePercent).toBe('taxRate.invalid');
  });

  it('is isolated per company', async () => {
    const future = await call(ctx, 'POST', '/api/company/tax-rates', {
      cookie: a.managerCookie,
      body: { ratePercent: '20', effectiveFrom: dayFromToday(60) },
    });
    const res = await call(ctx, 'DELETE', `/api/company/tax-rates/${future.body.id}`, { cookie: b.managerCookie });
    expect(res.status).toBe(404);
    const listB = (await call(ctx, 'GET', '/api/company/tax-rates', { cookie: b.managerCookie })).body;
    expect(listB.map((r: { id: string }) => r.id)).not.toContain(future.body.id);
  });
});

describe('permissions', () => {
  it('needs settings.manage for both screens', async () => {
    const branch = (await call(ctx, 'POST', '/api/company/branches', { cookie: a.managerCookie, body: branchBody('F') })).body.id;
    const roles = (await call(ctx, 'GET', '/api/company/roles', { cookie: a.managerCookie })).body;
    const username = `view-${unique()}`;
    const password = testPassword();
    await call(ctx, 'POST', '/api/company/users', {
      cookie: a.managerCookie,
      body: {
        name: 'مشاهد',
        username,
        password,
        roleId: roles.find((r: { key: string }) => r.key === 'viewer').id,
        branchIds: [branch],
      },
    });
    const viewer = await login(ctx, username, password);
    for (const [method, url, body] of [
      ['GET', '/api/company/bank-accounts', undefined],
      ['POST', '/api/company/bank-accounts', bank(IBAN_2)],
      ['GET', '/api/company/tax-rates', undefined],
      ['POST', '/api/company/tax-rates', { ratePercent: '5', effectiveFrom: dayFromToday(5) }],
    ] as const) {
      const res = await call(ctx, method, url, { cookie: viewer, ...(body ? { body } : {}) });
      expect(res.status, `${method} ${url}`).toBe(403);
    }
  });
});
