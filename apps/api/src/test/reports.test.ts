import { MockZatca } from '@zatca/zatca/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { riyadhToday } from '../company/tax-rates.controller.js';
import { SubmissionService } from '../documents/submission.service.js';
import { OnboardingService } from '../zatca/onboarding.service.js';
import { call, completeCompany, createCompany, createPlatformAdmin, createTestContext, login, testPassword, unique, type TestCompany, type TestContext } from './helpers.js';

describe('reports', () => {
  let ctx: TestContext;
  const mock = new MockZatca();
  let a: TestCompany;
  let b: TestCompany;
  const today = riyadhToday();
  const period = `from=${today}&to=${today}`;

  const get = (path: string, cookie = a.managerCookie) => call(ctx, 'GET', `/api/reports/${path}`, { cookie });

  async function approve(id: string) {
    expect((await call(ctx, 'POST', `/api/documents/${id}/approve`, { cookie: a.managerCookie })).status).toBe(200);
    await Promise.all(ctx.app.get(SubmissionService).inFlight);
  }

  async function create(path: string, body: Record<string, unknown>) {
    const res = await call(ctx, 'POST', path, { cookie: a.managerCookie, body });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.id as string;
  }

  beforeAll(async () => {
    const url = await mock.start();
    ctx = await createTestContext({ ZATCA_ENV: 'sandbox', ZATCA_BASE_URL: url });
    const admin = await createPlatformAdmin(ctx);
    a = await createCompany(ctx, admin.cookie);
    b = await createCompany(ctx, admin.cookie);
    await completeCompany(ctx, a);
    expect((await call(ctx, 'POST', '/api/company/zatca/onboard', { cookie: a.managerCookie, body: { invoiceType: '1100', otp: '123345' } })).status).toBe(202);
    await Promise.all(ctx.app.get(OnboardingService).inFlight);
    const customer = await create('/api/customers', { type: 'COMPANY', nameAr: `عميل ${unique()}`, nameEn: `Customer ${unique()}`, vatNumber: '399999999800003', city: 'الرياض', district: 'حي', street: 'شارع', buildingNumber: '4321', postalCode: '54321' });
    const invoice = (profile: string, unitPrice: string) =>
      create('/api/invoices', { profile, customerId: customer, supplyDate: '2026-12-01', dueDate: '2026-12-31', paymentMethod: 'CREDIT', lines: [{ description: 'خدمة', quantity: '1', unitPrice }] });

    const standard = await invoice('STANDARD', '1000');
    await approve(standard);
    await approve(await invoice('SIMPLIFIED', '500'));
    await invoice('STANDARD', '9999'); // a draft: never counted
    await approve(await create('/api/notes', { kind: 'CREDIT', originalId: standard, noteType: 'RETURN', reason: 'مرتجع جزئي', lines: [{ description: 'مرتجع', quantity: '1', unitPrice: '100' }] }));
    await approve(await create('/api/notes', { kind: 'DEBIT', originalId: standard, reason: 'فرق سعر', lines: [{ description: 'فرق', quantity: '1', unitPrice: '200' }] }));
    await create('/api/receipts', { date: today, customerId: customer, invoiceId: standard, amount: '300', paymentMethod: 'CASH', description: 'دفعة' });
  }, 90_000);
  afterAll(async () => {
    await ctx.close();
    await mock.stop();
  });

  it('lists the period’s valid documents with totals over the whole period', async () => {
    const invoices = await get(`invoices?${period}`);
    expect(invoices.status).toBe(200);
    expect(invoices.body.total).toBe(2);
    expect(invoices.body.sums).toEqual({ taxExclusive: '1500.00', taxTotal: '225.00', taxInclusive: '1725.00' });
    expect((await get(`invoices?${period}&profile=SIMPLIFIED`)).body.sums.taxInclusive).toBe('575.00');
    // Paged, but the totals still cover the whole period.
    const page = await get(`invoices?${period}&pageSize=5&page=2`);
    expect(page.body.items).toEqual([]);
    expect(page.body.sums.taxInclusive).toBe('1725.00');

    expect((await get(`credit?${period}`)).body).toMatchObject({ total: 1, sums: { taxInclusive: '115.00' } });
    expect((await get(`credit?${period}&noteType=DISCOUNT`)).body.total).toBe(0);
    expect((await get(`debit?${period}`)).body).toMatchObject({ total: 1, sums: { taxInclusive: '230.00' } });
    expect((await get(`receipts?${period}`)).body).toMatchObject({ total: 1, sums: { amount: '300.00' } });
    expect((await get('invoices?from=2020-01-01&to=2020-12-31')).body.total).toBe(0);
  });

  it('sums VAT: sales plus debit notes minus credit notes', async () => {
    const vat = await get(`vat?${period}`);
    expect(vat.status).toBe(200);
    expect(vat.body.net).toEqual({ taxExclusive: '1600.00', taxTotal: '240.00', taxInclusive: '1840.00' });
    const row = (kind: string, profile: string) => vat.body.rows.find((r: { kind: string; profile: string }) => r.kind === kind && r.profile === profile);
    expect(row('INVOICE', 'STANDARD')).toMatchObject({ count: 1, taxTotal: '150.00' });
    expect(row('INVOICE', 'SIMPLIFIED')).toMatchObject({ count: 1, taxTotal: '75.00' });
    expect(row('CREDIT', 'STANDARD')).toMatchObject({ count: 1, taxTotal: '15.00' });
  });

  it('fills the home cards and warns 30 days before the certificate ends', async () => {
    const home = await call(ctx, 'GET', '/api/home', { cookie: a.managerCookie });
    expect(home.status).toBe(200);
    expect(home.body.cards).toMatchObject({ review: 1, rejected: 0, unreported: 0, month: { count: 2, taxExclusive: '1500.00', taxInclusive: '1725.00' } });
    expect(home.body.certificate).toBeNull();

    const unit = await ctx.db.egsUnit.findFirstOrThrow({ where: { tenantId: a.id } });
    const original = unit.certExpiresAt;
    await ctx.db.egsUnit.update({ where: { id: unit.id }, data: { certExpiresAt: new Date(Date.now() + 10.5 * 86_400_000) } });
    try {
      expect((await call(ctx, 'GET', '/api/home', { cookie: a.managerCookie })).body.certificate).toMatchObject({ daysLeft: 10, expired: false });
    } finally {
      await ctx.db.egsUnit.update({ where: { id: unit.id }, data: { certExpiresAt: original } });
    }
    // Another company: its own (empty) numbers, no certificate.
    expect((await call(ctx, 'GET', '/api/home', { cookie: b.managerCookie })).body).toMatchObject({ cards: { review: 0, month: { count: 0 } }, certificate: null });
  });

  it('is per company, for reports.view, and refuses unknown reports', async () => {
    expect((await get(`invoices?${period}`, b.managerCookie)).body.total).toBe(0);
    expect((await get(`vat?${period}`, b.managerCookie)).body.net.taxInclusive).toBe('0.00');
    expect((await get('payroll')).status).toBe(404);

    const roles = (await call(ctx, 'GET', '/api/company/roles', { cookie: a.managerCookie })).body as { id: string; key: string }[];
    const username = `entry-${unique()}`;
    const password = testPassword();
    expect((await call(ctx, 'POST', '/api/company/users', { cookie: a.managerCookie, body: { name: 'موظف', username, password, roleId: roles.find((r) => r.key === 'data_entry')!.id } })).status).toBe(201);
    const first = await login(ctx, username, password);
    const own = testPassword();
    expect((await call(ctx, 'POST', '/api/auth/change-password', { cookie: first, body: { currentPassword: password, newPassword: own } })).status).toBe(204);
    expect((await get(`invoices?${period}`, await login(ctx, username, own))).status).toBe(403);
  }, 60_000);
});
