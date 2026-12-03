import { MockZatca } from '@zatca/zatca/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { riyadhToday } from '../company/tax-rates.controller.js';
import { SubmissionService } from '../documents/submission.service.js';
import { OnboardingService } from '../zatca/onboarding.service.js';
import { call, completeCompany, createCompany, createPlatformAdmin, createTestContext, login, randomPrefix, testPassword, unique, type TestCompany, type TestContext } from './helpers.js';

describe('receipts', () => {
  let ctx: TestContext;
  const mock = new MockZatca();
  let a: TestCompany;
  let b: TestCompany;
  let prefix: string;
  let customer: string;
  let other: string;
  const today = riyadhToday();

  const newCustomer = async (co: TestCompany) => {
    const res = await call(ctx, 'POST', '/api/customers', {
      cookie: co.managerCookie,
      body: { type: 'COMPANY', nameAr: `عميل ${unique()}`, nameEn: `Customer ${unique()}`, vatNumber: '399999999800003', city: 'الرياض', district: 'حي', street: 'شارع', buildingNumber: '4321', postalCode: '54321' },
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.id as string;
  };

  /** An invoice of 1000 + 15% VAT = 1150, approved (and cleared by the mock) unless `approve` is false. */
  async function invoice(customerId: string, profile: 'STANDARD' | 'SIMPLIFIED' = 'STANDARD', approve = true) {
    const res = await call(ctx, 'POST', '/api/invoices', {
      cookie: a.managerCookie,
      body: { profile, customerId, supplyDate: '2026-12-01', dueDate: '2026-12-31', paymentMethod: 'CREDIT', lines: [{ description: 'خدمة', quantity: '1', unitPrice: '1000' }] },
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const id = res.body.id as string;
    if (approve) {
      expect((await call(ctx, 'POST', `/api/documents/${id}/approve`, { cookie: a.managerCookie })).status).toBe(200);
      await Promise.all(ctx.app.get(SubmissionService).inFlight);
    }
    return id;
  }

  const pay = (body: Record<string, unknown>, cookie = a.managerCookie) =>
    call(ctx, 'POST', '/api/receipts', { cookie, body: { date: today, paymentMethod: 'CASH', description: 'دفعة من العميل', ...body } });

  const dueOf = async (customerId: string, invoiceId: string) => {
    const res = await call(ctx, 'GET', `/api/receipts/options/invoices?customerId=${customerId}`, { cookie: a.managerCookie });
    expect(res.status).toBe(200);
    return (res.body as { id: string; due: string; paid: string; total: string }[]).find((i) => i.id === invoiceId);
  };

  beforeAll(async () => {
    const url = await mock.start();
    ctx = await createTestContext({ ZATCA_ENV: 'sandbox', ZATCA_BASE_URL: url });
    const admin = await createPlatformAdmin(ctx);
    a = await createCompany(ctx, admin.cookie);
    b = await createCompany(ctx, admin.cookie);
    prefix = randomPrefix();
    await completeCompany(ctx, a, { prefix });
    await completeCompany(ctx, b);
    const linked = await call(ctx, 'POST', '/api/company/zatca/onboard', { cookie: a.managerCookie, body: { invoiceType: '1100', otp: '123345' } });
    expect(linked.status).toBe(202);
    await Promise.all(ctx.app.get(OnboardingService).inFlight);
    customer = await newCustomer(a);
    other = await newCustomer(a);
  }, 60_000);
  afterAll(async () => {
    await ctx.close();
    await mock.stop();
  });

  it('takes payments up to what is still due, numbered from the company code', async () => {
    const inv = await invoice(customer);
    expect(await dueOf(customer, inv)).toMatchObject({ total: '1150.00', paid: '0.00', due: '1150.00' });

    const first = await pay({ customerId: customer, invoiceId: inv, amount: '400' });
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    expect(first.body.number).toBe(`${prefix}-RV-000001`);
    expect(await dueOf(customer, inv)).toMatchObject({ paid: '400.00', due: '750.00' });

    const tooMuch = await pay({ customerId: customer, invoiceId: inv, amount: '750.01' });
    expect(tooMuch.status).toBe(400);
    expect(tooMuch.body.fields).toEqual({ amount: 'receipt.exceedsDue' });

    // A credit note of 100 + 15 takes from what is due.
    const note = await call(ctx, 'POST', '/api/notes', {
      cookie: a.managerCookie,
      body: { kind: 'CREDIT', originalId: inv, noteType: 'DISCOUNT', reason: 'خصم بعد البيع', lines: [{ description: 'خصم', quantity: '1', unitPrice: '100' }] },
    });
    expect(note.status, JSON.stringify(note.body)).toBe(201);
    expect((await call(ctx, 'POST', `/api/documents/${note.body.id}/approve`, { cookie: a.managerCookie })).status).toBe(200);
    expect(await dueOf(customer, inv)).toMatchObject({ total: '1035.00', due: '635.00' });

    const rest = await pay({ customerId: customer, invoiceId: inv, amount: '635.00' });
    expect(rest.status, JSON.stringify(rest.body)).toBe(201);
    expect(rest.body.number).toBe(`${prefix}-RV-000002`);
    // Paid in full: no longer offered.
    expect(await dueOf(customer, inv)).toBeUndefined();

    const got = await call(ctx, 'GET', `/api/receipts/${first.body.id}`, { cookie: a.managerCookie });
    expect(got.status).toBe(200);
    expect(got.body).toMatchObject({ number: `${prefix}-RV-000001`, amount: '400.00', date: today, paymentMethod: 'CASH', bankName: null, invoice: { id: inv } });
  });

  it('lets only one of two payments into the same remaining amount', async () => {
    const inv = await invoice(customer);
    const results = await Promise.all([pay({ customerId: customer, invoiceId: inv, amount: '700' }), pay({ customerId: customer, invoiceId: inv, amount: '700' })]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 400]);
    expect(await dueOf(customer, inv)).toMatchObject({ paid: '700.00', due: '450.00' });
  });

  it('refuses drafts, another customer’s invoice, a future date and a bank transfer without a bank', async () => {
    const draft = await invoice(customer, 'STANDARD', false);
    expect((await pay({ customerId: customer, invoiceId: draft, amount: '1' })).body.fields).toEqual({ invoiceId: 'invoice.notDue' });

    const inv = await invoice(customer);
    expect((await pay({ customerId: other, invoiceId: inv, amount: '1' })).body.fields).toEqual({ invoiceId: 'invoice.notDue' });
    expect((await pay({ customerId: customer, invoiceId: inv, amount: '1', date: '2099-01-01' })).body.fields).toEqual({ date: 'date.future' });
    expect((await pay({ customerId: customer, invoiceId: inv, amount: '0' })).body.fields).toEqual({ amount: 'amount.invalid' });
    expect((await pay({ customerId: customer, invoiceId: inv, amount: '1', description: '' })).body.fields).toEqual({ description: 'description.required' });

    expect((await pay({ customerId: customer, invoiceId: inv, amount: '1', paymentMethod: 'BANK_TRANSFER' })).body.fields).toEqual({ paymentMethod: 'bank.missing' });
    const bank = await call(ctx, 'PUT', '/api/company/bank-account', { cookie: a.managerCookie, body: { bankName: 'بنك تجريبي', accountName: 'حساب الشركة', iban: 'SA0380000000608010167519' } });
    expect(bank.status, JSON.stringify(bank.body)).toBe(204);
    const viaBank = await pay({ customerId: customer, invoiceId: inv, amount: '1', paymentMethod: 'BANK_TRANSFER' });
    expect(viaBank.status).toBe(201);
    expect((await call(ctx, 'GET', `/api/receipts/${viaBank.body.id}`, { cookie: a.managerCookie })).body).toMatchObject({ bankName: 'بنك تجريبي', bankIban: 'SA0380000000608010167519' });
  });

  it('counts a simplified invoice from issue', async () => {
    const inv = await invoice(customer, 'SIMPLIFIED');
    expect(await dueOf(customer, inv)).toMatchObject({ due: '1150.00' });
    expect((await pay({ customerId: customer, invoiceId: inv, amount: '1150' })).status).toBe(201);
  });

  it('lists, searches and filters', async () => {
    const list = await call(ctx, 'GET', `/api/receipts?customerId=${customer}`, { cookie: a.managerCookie });
    expect(list.status).toBe(200);
    expect(list.body.total).toBeGreaterThanOrEqual(4);
    expect(list.body.items.every((r: { customer: { id: string } }) => r.customer.id === customer)).toBe(true);
    const found = await call(ctx, 'GET', `/api/receipts?q=${encodeURIComponent(`${prefix}-RV-000002`)}`, { cookie: a.managerCookie });
    expect(found.body.items.map((r: { number: string }) => r.number)).toEqual([`${prefix}-RV-000002`]);
    expect((await call(ctx, 'GET', `/api/receipts?customerId=${other}`, { cookie: a.managerCookie })).body.total).toBe(0);
  });

  it('keeps receipts inside their company', async () => {
    const inv = await invoice(customer);
    const r = await pay({ customerId: customer, invoiceId: inv, amount: '10' });
    expect(r.status).toBe(201);
    expect((await call(ctx, 'GET', `/api/receipts/${r.body.id}`, { cookie: b.managerCookie })).status).toBe(404);
    expect((await call(ctx, 'GET', `/api/receipts/${r.body.id}/pdf`, { cookie: b.managerCookie })).status).toBe(404);
    expect((await call(ctx, 'GET', '/api/receipts', { cookie: b.managerCookie })).body.total).toBe(0);
    expect(await call(ctx, 'GET', `/api/receipts/options/invoices?customerId=${customer}`, { cookie: b.managerCookie }).then((x) => x.body)).toEqual([]);
    const cross = await call(ctx, 'POST', '/api/receipts', { cookie: b.managerCookie, body: { date: today, customerId: customer, invoiceId: inv, amount: '1', paymentMethod: 'CASH', description: 'محاولة' } });
    expect(cross.body.fields).toEqual({ customerId: 'customer.notFound' });
  });

  it('is for receipts.manage only (collector yes, viewer no)', async () => {
    const roles = (await call(ctx, 'GET', '/api/company/roles', { cookie: a.managerCookie })).body as { id: string; key: string }[];
    const userWith = async (key: string) => {
      const username = `${key}-${unique()}`;
      const password = testPassword();
      const res = await call(ctx, 'POST', '/api/company/users', { cookie: a.managerCookie, body: { name: 'موظف', username, password, roleId: roles.find((r) => r.key === key)!.id } });
      expect(res.status).toBe(201);
      const cookie = await login(ctx, username, password);
      // The manager set the password: change it first, like at a real first sign-in.
      const own = testPassword();
      expect((await call(ctx, 'POST', '/api/auth/change-password', { cookie, body: { currentPassword: password, newPassword: own } })).status).toBe(204);
      return login(ctx, username, own);
    };
    const collector = await userWith('collector');
    const viewer = await userWith('viewer');
    expect((await call(ctx, 'GET', '/api/receipts', { cookie: collector })).status).toBe(200);
    expect((await call(ctx, 'GET', '/api/receipts/options/customers', { cookie: collector })).status).toBe(200);
    for (const url of ['/api/receipts', '/api/receipts/options/customers', `/api/receipts/options/invoices?customerId=${customer}`]) {
      expect((await call(ctx, 'GET', url, { cookie: viewer })).status).toBe(403);
    }
    expect((await call(ctx, 'POST', '/api/receipts', { cookie: viewer, body: {} })).status).toBe(403);
  }, 60_000);

  it('shows paid and remaining on invoices, the customer balance and the statement', async () => {
    const c = await newCustomer(a);
    const inv = await invoice(c);
    const inv2 = await invoice(c);
    const draft = await invoice(c, 'STANDARD', false);
    expect((await pay({ customerId: c, invoiceId: inv, amount: '150' })).status).toBe(201);
    const debit = await call(ctx, 'POST', '/api/notes', {
      cookie: a.managerCookie,
      body: { kind: 'DEBIT', originalId: inv2, reason: 'فرق سعر', lines: [{ description: 'فرق', quantity: '1', unitPrice: '100' }] },
    });
    expect(debit.status, JSON.stringify(debit.body)).toBe(201);
    expect((await call(ctx, 'POST', `/api/documents/${debit.body.id}/approve`, { cookie: a.managerCookie })).status).toBe(200);

    const list = await call(ctx, 'GET', `/api/invoices?customerId=${c}`, { cookie: a.managerCookie });
    const row = (id: string) => list.body.items.find((i: { id: string }) => i.id === id);
    expect(row(inv).payment).toEqual({ paid: '150.00', due: '1000.00' });
    expect(row(inv2).payment).toEqual({ paid: '0.00', due: '1265.00' });
    expect(row(draft).payment).toBeNull();
    expect((await call(ctx, 'GET', `/api/documents/${inv}`, { cookie: a.managerCookie })).body.payment).toEqual({ total: '1150.00', paid: '150.00', due: '1000.00' });

    const customers = await call(ctx, 'GET', '/api/customers?pageSize=100', { cookie: a.managerCookie });
    expect(customers.body.items.find((x: { id: string }) => x.id === c).balance).toBe('2265.00');

    const st = await call(ctx, 'GET', `/api/customers/${c}/statement`, { cookie: a.managerCookie });
    expect(st.status).toBe(200);
    expect(st.body).toMatchObject({ opening: '0.00', debit: '2415.00', credit: '150.00', closing: '2265.00' });
    expect(st.body.entries.map((e: { type: string }) => e.type).sort()).toEqual(['DEBIT', 'INVOICE', 'INVOICE', 'RECEIPT']);
    expect(st.body.entries.at(-1).balance).toBe('2265.00');
    const later = await call(ctx, 'GET', `/api/customers/${c}/statement?from=2099-01-01`, { cookie: a.managerCookie });
    expect(later.body).toMatchObject({ opening: '2265.00', closing: '2265.00', entries: [] });

    expect((await call(ctx, 'GET', `/api/customers/${c}/statement`, { cookie: b.managerCookie })).status).toBe(404);
  });

  it('prints a voucher as an A4 PDF', async (t) => {
    if (!process.env.PDF_CHROMIUM_PATH) t.skip();
    const inv = await invoice(customer);
    const r = await pay({ customerId: customer, invoiceId: inv, amount: '50', description: '<b>دفعة</b>' });
    const res = await ctx.app.inject({ method: 'GET', url: `/api/receipts/${r.body.id}/pdf?download=1`, headers: { cookie: a.managerCookie, origin: 'http://localhost:3000' } });
    expect(res.statusCode, res.body.slice(0, 200)).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="T[A-Z0-9]+-RV-\d{6}\.pdf"$/);
    expect(res.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
  }, 60_000);
});
