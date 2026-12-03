import { MockZatca } from '@zatca/zatca/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SubmissionService } from '../documents/submission.service.js';
import { isPrintable, qrOf } from '../documents/print/print.service.js';
import { amount, esc, money, renderPrintHtml, type PrintData } from '../documents/print/template.js';
import { OnboardingService } from '../zatca/onboarding.service.js';
import { call, completeCompany, createCompany, createPlatformAdmin, createTestContext, randomPrefix, unique, type TestCompany, type TestContext } from './helpers.js';

describe('print template', () => {
  it('formats money and quantities without floating point', () => {
    expect(money('1234567.5')).toBe('1,234,567.50');
    expect(money('0')).toBe('0.00');
    expect(money('-15')).toBe('-15.00');
    expect(amount('2.000000')).toBe('2');
    expect(amount('1150.000000', 2)).toBe('1,150.00');
    expect(amount('22.500000', 2)).toBe('22.50');
    expect(amount('0.125000')).toBe('0.125');
  });

  it('escapes everything that comes from the database', () => {
    expect(esc(`<img src=x onerror="a('b')">&`)).toBe('&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;&amp;');
    const party = { nameAr: '<b>شركة</b>', nameEn: null, vatNumber: '399999999900003', crNumber: null, address: { street: '<script>x</script>', streetEn: null, district: null, city: 'الرياض', cityEn: null, buildingNumber: '1234', postalCode: '12345' } };
    const data: PrintData = {
      kind: 'CREDIT', profile: 'STANDARD', number: 'AB-CN-000001', issueDate: '2026-12-03', issueTime: '10:00:00', supplyDate: '2026-12-01', dueDate: '2026-12-31',
      paymentMethod: 'CASH', project: '<i>p</i>', purchaseOrder: null, original: { number: 'AB-000001', issueDate: '2026-12-01' }, noteType: 'RETURN', reason: '"><script>alert(1)</script>',
      seller: party, buyer: party,
      lines: [{ description: '</td><script>alert(2)</script>', quantity: '1.000000', unitPrice: '10.000000', net: '10.00', vat: '1.50', total: '11.50' }],
      vatRate: '15.00', lineExtension: '10.00', discount: '0.00', taxExclusive: '10.00', taxTotal: '1.50', taxInclusive: '11.50',
      bank: null, logo: null, qrSvg: '<svg></svg>', fontCss: '',
    };
    const html = renderPrintHtml(data);
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toContain('<b>شركة');
    expect(html).not.toContain('<i>p</i>');
    expect(html).toContain('&lt;script&gt;alert(2)&lt;/script&gt;');
    expect(html).toContain('إشعار دائن');
    expect(html).toContain('AB-000001');
  });

  it('prints only what the customer may receive', () => {
    expect(isPrintable({ profile: 'STANDARD', status: 'CLEARED' })).toBe(true);
    for (const status of ['DRAFT', 'ISSUED', 'REJECTED']) expect(isPrintable({ profile: 'STANDARD', status })).toBe(false);
    expect(isPrintable({ profile: 'SIMPLIFIED', status: 'ISSUED' })).toBe(true);
    expect(isPrintable({ profile: 'SIMPLIFIED', status: 'REPORTED' })).toBe(true);
    for (const status of ['DRAFT', 'REJECTED']) expect(isPrintable({ profile: 'SIMPLIFIED', status })).toBe(false);
  });

  it("reads ZATCA's QR from a cleared XML", () => {
    const xml = `<cac:AdditionalDocumentReference>\n  <cbc:ID>QR</cbc:ID>\n  <cac:Attachment>\n    <cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">AQRBQkNE\n</cbc:EmbeddedDocumentBinaryObject>\n  </cac:Attachment>\n</cac:AdditionalDocumentReference>`;
    expect(qrOf(xml)).toBe('AQRBQkNE');
    expect(qrOf('<Invoice/>')).toBeNull();
  });
});

describe('GET /documents/:id/pdf', () => {
  let ctx: TestContext;
  const mock = new MockZatca();
  let a: TestCompany;
  let b: TestCompany;
  let adminCookie: string;
  let customer: string;

  const pdf = (id: string, cookie: string, query = '') =>
    ctx.app.inject({ method: 'GET', url: `/api/documents/${id}/pdf${query}`, headers: { cookie, origin: 'http://localhost:3000' } });

  async function issue(profile: 'STANDARD' | 'SIMPLIFIED', approve = true) {
    const res = await call(ctx, 'POST', '/api/invoices', {
      cookie: a.managerCookie,
      body: {
        profile,
        ...(profile === 'STANDARD' ? { customerId: customer } : {}),
        supplyDate: '2026-12-01',
        dueDate: '2026-12-31',
        paymentMethod: 'CASH',
        lines: [{ description: 'خدمة <تجربة>', quantity: '1', unitPrice: '100' }],
      },
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const id = res.body.id as string;
    if (approve) {
      expect((await call(ctx, 'POST', `/api/documents/${id}/approve`, { cookie: a.managerCookie })).status).toBe(200);
      await Promise.all(ctx.app.get(SubmissionService).inFlight);
    }
    return id;
  }

  beforeAll(async () => {
    const url = await mock.start();
    ctx = await createTestContext({ ZATCA_ENV: 'sandbox', ZATCA_BASE_URL: url });
    adminCookie = (await createPlatformAdmin(ctx)).cookie;
    a = await createCompany(ctx, adminCookie);
    b = await createCompany(ctx, adminCookie);
    await completeCompany(ctx, a, { prefix: randomPrefix() });
    const linked = await call(ctx, 'POST', '/api/company/zatca/onboard', { cookie: a.managerCookie, body: { invoiceType: '1100', otp: '123345' } });
    expect(linked.status).toBe(202);
    await Promise.all(ctx.app.get(OnboardingService).inFlight);
    const c = await call(ctx, 'POST', '/api/customers', {
      cookie: a.managerCookie,
      body: { type: 'COMPANY', nameAr: `عميل ${unique()}`, nameEn: `Customer ${unique()}`, vatNumber: '399999999800003', city: 'الرياض', district: 'حي', street: 'شارع', buildingNumber: '4321', postalCode: '54321' },
    });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    customer = c.body.id as string;
  }, 60_000);
  afterAll(async () => {
    await ctx.close();
    await mock.stop();
  });

  it('is not found for a draft, for another company and for a platform admin', async () => {
    const draft = await issue('STANDARD', false);
    expect((await pdf(draft, a.managerCookie)).statusCode).toBe(404);
    const cleared = await issue('STANDARD');
    expect((await call(ctx, 'GET', `/api/documents/${cleared}`, { cookie: a.managerCookie })).body.status).toBe('CLEARED');
    expect((await pdf(cleared, b.managerCookie)).statusCode).toBe(404);
    expect([401, 403]).toContain((await pdf(cleared, adminCookie)).statusCode);
    expect((await pdf('not-an-id!', a.managerCookie)).statusCode).toBe(404);
  });

  it('renders a cleared tax invoice and a simplified one as an A4 PDF', async (t) => {
    // Needs a Chromium (PDF_CHROMIUM_PATH or Playwright's own); CI without one skips this.
    if (!process.env.PDF_CHROMIUM_PATH) t.skip();
    for (const profile of ['STANDARD', 'SIMPLIFIED'] as const) {
      const id = await issue(profile);
      const res = await pdf(id, a.managerCookie, '?download=1');
      expect(res.statusCode, res.body.slice(0, 200)).toBe(200);
      expect(res.headers['content-type']).toBe('application/pdf');
      expect(res.headers['content-disposition']).toMatch(/^attachment; filename="[A-Z0-9]+-\d{6}\.pdf"$/);
      expect(res.headers['cache-control']).toBe('private, no-store');
      expect(res.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    }
  }, 60_000);
});
