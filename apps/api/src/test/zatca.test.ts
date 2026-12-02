import { MockZatca } from '@zatca/zatca/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OnboardingService } from '../zatca/onboarding.service.js';
import { branchBody, call, createCompany, createPlatformAdmin, createTestContext, login, testPassword, unique, type TestCompany, type TestContext } from './helpers.js';

let ctx: TestContext;
const mock = new MockZatca();
let a: TestCompany;
let b: TestCompany;

const fullAddress = (name: string) => ({ ...branchBody(name), district: 'حي الاختبار', street: 'شارع الاختبار' });

async function newBranch(co: TestCompany, body: Record<string, unknown> = fullAddress(unique())): Promise<string> {
  const res = await call(ctx, 'POST', '/api/company/branches', { cookie: co.managerCookie, body });
  expect(res.status).toBe(201);
  return res.body.id;
}

/** Waits for the background run(s) to finish, then returns the branch's status. */
async function settled(co: TestCompany, branchId: string) {
  await Promise.all(ctx.app.get(OnboardingService).inFlight);
  const res = await call(ctx, 'GET', `/api/company/branches/${branchId}/zatca`, { cookie: co.managerCookie });
  expect(res.status).toBe(200);
  return res.body;
}

const onboard = (co: TestCompany, branchId: string, body: Record<string, unknown>) =>
  call(ctx, 'POST', `/api/company/branches/${branchId}/zatca/onboard`, { cookie: co.managerCookie, body });

beforeAll(async () => {
  const url = await mock.start();
  ctx = await createTestContext({ ZATCA_ENV: 'sandbox', ZATCA_BASE_URL: url });
  const admin = await createPlatformAdmin(ctx);
  a = await createCompany(ctx, admin.cookie);
  b = await createCompany(ctx, admin.cookie);
});
afterAll(async () => {
  await ctx.close();
  await mock.stop();
});

describe('ZATCA onboarding', () => {
  it('links a branch: CSID (OTP) → 6 compliance documents → production CSID', async () => {
    const branchId = await newBranch(a);
    const before = await settled(a, branchId);
    expect(before).toMatchObject({ env: 'sandbox', step: null, running: false });

    const started = await onboard(a, branchId, { invoiceType: '1100', otp: '123345' });
    expect(started.status).toBe(202);
    expect(started.body).toMatchObject({ step: 'CSID', running: true, invoiceType: '1100' });

    const done = await settled(a, branchId);
    expect(done).toMatchObject({ step: 'ACTIVE', running: false, lastError: null, invoiceType: '1100' });
    expect(new Date(done.certExpiresAt).getTime()).toBeGreaterThan(Date.now());
    expect(done.certSerial).toBeTruthy();
    expect(mock.calls.filter((c) => c.path === '/compliance/invoices')).toHaveLength(6);

    // Nothing secret reaches the browser, and the database holds only encrypted values.
    const text = JSON.stringify(done);
    expect(text).not.toMatch(/token|secret|privateKey|BEGIN/i);
    const unit = await ctx.db.egsUnit.findFirstOrThrow({ where: { branchId } });
    for (const sealed of [unit.privateKeyEnc, unit.complianceTokenEnc, unit.complianceSecretEnc, unit.productionTokenEnc, unit.productionSecretEnc, unit.dekEnc]) {
      expect(sealed).toMatch(/^v1\./);
    }
    expect(unit.privateKeyEnc).not.toContain('PRIVATE KEY');
    expect(unit.icv).toBe(0n);

    const list = (await call(ctx, 'GET', '/api/company/branches', { cookie: a.managerCookie })).body as { id: string; zatca: unknown }[];
    expect(list.find((x) => x.id === branchId)!.zatca).toMatchObject({ step: 'ACTIVE', certExpiresAt: done.certExpiresAt });

    // Linked once: a second run is refused.
    const again = await onboard(a, branchId, { invoiceType: '1100', otp: '123345' });
    expect(again.status).toBe(409);
    expect(again.body.error).toBe('zatca.alreadyLinked');

    const audit = await ctx.db.auditLog.findMany({ where: { tenantId: a.id, entityId: unit.id }, orderBy: { createdAt: 'asc' } });
    expect(audit.map((e) => e.action)).toEqual(['zatca.onboarding.started', 'zatca.linked']);
    expect(JSON.stringify(audit)).not.toContain('123345');
  });

  it('keeps a wrong OTP at the first step with ZATCA’s message, and resumes from there', async () => {
    const branchId = await newBranch(a);
    expect((await onboard(a, branchId, { invoiceType: '0100', otp: '000000' })).status).toBe(202);
    const failed = await settled(a, branchId);
    expect(failed).toMatchObject({ step: 'CSID', running: false, lastError: { step: 'CSID', status: 400, retry: false, messages: [{ code: 'Invalid-OTP' }] } });

    // The first step needs an OTP.
    const noOtp = await onboard(a, branchId, { invoiceType: '0100' });
    expect(noOtp.status).toBe(400);
    expect(noOtp.body.fields.otp).toBe('otp.required');

    expect((await onboard(a, branchId, { invoiceType: '0100', otp: '123345' })).status).toBe(202);
    expect(await settled(a, branchId)).toMatchObject({ step: 'ACTIVE', invoiceType: '0100', lastError: null });
  });

  it('resumes a failed later step without a new OTP', async () => {
    const branchId = await newBranch(a);
    mock.failNext('/production/csids', 503, 'Service-Unavailable', 'Service is temporarily unavailable');
    await onboard(a, branchId, { invoiceType: '1000', otp: '123345' });
    expect(await settled(a, branchId)).toMatchObject({ step: 'PRODUCTION', lastError: { step: 'PRODUCTION', status: 503, retry: true } });

    const before = mock.calls.length;
    expect((await onboard(a, branchId, { invoiceType: '1000' })).status).toBe(202);
    expect(await settled(a, branchId)).toMatchObject({ step: 'ACTIVE', lastError: null });
    // Resumed at the production CSID: no new compliance CSID, no compliance documents again.
    expect(mock.calls.slice(before).map((c) => c.path)).toEqual(['/production/csids']);
  });

  it('asks for the full national address before contacting ZATCA', async () => {
    const branchId = await newBranch(a, branchBody(unique())); // no street / district
    const res = await onboard(a, branchId, { invoiceType: '1100', otp: '123345' });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: 'zatca.addressIncomplete', fields: { street: 'required', district: 'required' } });
    expect(await ctx.db.egsUnit.count({ where: { branchId } })).toBe(0);
  });

  it('validates the input', async () => {
    const branchId = await newBranch(a);
    const res = await onboard(a, branchId, { invoiceType: '9999', otp: '12' });
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.fields).sort()).toEqual(['invoiceType', 'otp']);
  });

  it('refuses a second run while one is in progress', async () => {
    const branchId = await newBranch(a);
    const first = onboard(a, branchId, { invoiceType: '1100', otp: '123345' });
    const second = onboard(a, branchId, { invoiceType: '1100', otp: '123345' });
    const statuses = [(await first).status, (await second).status].sort();
    expect(statuses).toEqual([202, 409]);
    expect(await settled(a, branchId)).toMatchObject({ step: 'ACTIVE' });
  });

  it("another company's branch is not found (404)", async () => {
    const branchId = await newBranch(a);
    expect((await call(ctx, 'GET', `/api/company/branches/${branchId}/zatca`, { cookie: b.managerCookie })).status).toBe(404);
    expect((await onboard(b, branchId, { invoiceType: '1100', otp: '123345' })).status).toBe(404);
    expect(await ctx.db.egsUnit.count({ where: { branchId } })).toBe(0);
  });

  it('needs the settings permission', async () => {
    const branchId = await newBranch(a);
    const roles = (await call(ctx, 'GET', '/api/company/roles', { cookie: a.managerCookie })).body as { id: string; key: string }[];
    const username = `viewer-${unique()}`;
    const password = testPassword();
    const created = await call(ctx, 'POST', '/api/company/users', {
      cookie: a.managerCookie,
      body: { name: 'viewer', username, password, roleId: roles.find((r) => r.key === 'reviewer')!.id, branchIds: [branchId] },
    });
    expect(created.status).toBe(201);
    const cookie = await login(ctx, username, password);
    expect((await call(ctx, 'GET', `/api/company/branches/${branchId}/zatca`, { cookie })).status).toBe(403);
    expect((await call(ctx, 'POST', `/api/company/branches/${branchId}/zatca/onboard`, { cookie, body: { invoiceType: '1100', otp: '123345' } })).status).toBe(403);
  });
});
