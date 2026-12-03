import { INITIAL_PIH } from '@zatca/zatca';
import { MockZatca } from '@zatca/zatca/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SubmissionService } from '../documents/submission.service.js';
import { OnboardingService } from '../zatca/onboarding.service.js';
import { call, completeCompany, createCompany, createPlatformAdmin, createTestContext, login, randomPrefix, testPassword, unique, type TestCompany, type TestContext } from './helpers.js';

let ctx: TestContext;
const mock = new MockZatca();
let a: TestCompany;
let b: TestCompany;
let adminCookie: string;
/** Company A is linked with the (mock) ZATCA, with its invoice code and a full-address B2B customer. */
const prefix = randomPrefix();
let customer: string;
/** Company B has its address and code but is not linked. */
let bCustomer: string;
const customerBody = (extra: Record<string, unknown> = {}) => ({
  type: 'COMPANY',
  nameAr: `عميل ${unique()}`,
  nameEn: `Customer ${unique()}`,
  vatNumber: '399999999800003',
  city: 'الرياض',
  district: 'حي العميل',
  street: 'شارع العميل',
  buildingNumber: '4321',
  postalCode: '54321',
  ...extra,
});

const lines = [
  { description: 'خدمة استشارية', quantity: '2', unitPrice: '150.50' },
  { description: 'Item two', quantity: 1, unitPrice: '99.99' },
];
const invoice = (extra: Record<string, unknown> = {}) => ({
  profile: 'STANDARD',
  customerId: customer,
  supplyDate: '2026-12-01',
  dueDate: '2026-12-31',
  paymentMethod: 'BANK_TRANSFER',
  discount: '10',
  lines,
  ...extra,
});

async function link(co: TestCompany, invoiceType = '1100') {
  const res = await call(ctx, 'POST', '/api/company/zatca/onboard', { cookie: co.managerCookie, body: { invoiceType, otp: '123345' } });
  expect(res.status).toBe(202);
  await Promise.all(ctx.app.get(OnboardingService).inFlight);
}

async function newCustomer(co: TestCompany, body = customerBody()) {
  const res = await call(ctx, 'POST', '/api/customers', { cookie: co.managerCookie, body });
  expect(res.status).toBe(201);
  return res.body.id as string;
}

async function draft(cookie = a.managerCookie, body: Record<string, unknown> = invoice()) {
  const res = await call(ctx, 'POST', '/api/invoices', { cookie, body });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.id as string;
}

/** Approves, then waits for any background reporting. */
async function approve(id: string, cookie = a.managerCookie) {
  const res = await call(ctx, 'POST', `/api/documents/${id}/approve`, { cookie });
  await Promise.all(ctx.app.get(SubmissionService).inFlight);
  return res;
}

const get = async (id: string, cookie = a.managerCookie) => (await call(ctx, 'GET', `/api/documents/${id}`, { cookie })).body;

async function invite(co: TestCompany, key: string) {
  const roles = (await call(ctx, 'GET', '/api/company/roles', { cookie: co.managerCookie })).body as { id: string; key: string }[];
  const username = `${key}-${unique()}`;
  const password = testPassword();
  const res = await call(ctx, 'POST', '/api/company/users', {
    cookie: co.managerCookie,
    body: { name: `user ${key}`, username, password, roleId: roles.find((r) => r.key === key)!.id },
  });
  expect(res.status).toBe(201);
  return login(ctx, username, password);
}

beforeAll(async () => {
  const url = await mock.start();
  ctx = await createTestContext({ ZATCA_ENV: 'sandbox', ZATCA_BASE_URL: url });
  adminCookie = (await createPlatformAdmin(ctx)).cookie;
  a = await createCompany(ctx, adminCookie);
  b = await createCompany(ctx, adminCookie);
  await completeCompany(ctx, a, { prefix });
  await link(a);
  customer = await newCustomer(a);
  await completeCompany(ctx, b);
  bCustomer = await newCustomer(b);
}, 60_000);
afterAll(async () => {
  await ctx.close();
  await mock.stop();
});

describe('invoice drafts', () => {
  it('computes every amount on the server with the rate of the supply date', async () => {
    const id = await draft();
    const doc = await get(id);
    expect(doc).toMatchObject({
      kind: 'INVOICE',
      profile: 'STANDARD',
      status: 'DRAFT',
      number: null,
      supplyDate: '2026-12-01',
      vatRate: '15',
      discount: '10',
      lineExtension: '400.99',
      taxExclusive: '390.99',
      // 390.99 × 15% = 58.6485 → 58.65 on the total, not the sum of rounded lines (45.15 + 15.00).
      taxTotal: '58.65',
      taxInclusive: '449.64',
      createdBy: 'مدير اختبار',
    });
    expect(doc.lines.map((l: { net: string; vat: string; total: string }) => [l.net, l.vat, l.total])).toEqual([
      ['301', '45.15', '346.15'],
      ['99.99', '15', '114.99'],
    ]);

    const preview = await call(ctx, 'POST', '/api/documents/preview', { cookie: a.managerCookie, body: { supplyDate: '2026-12-01', discount: '10', lines } });
    expect(preview.status).toBe(200);
    expect(preview.body).toMatchObject({ vatRate: '15.00', taxTotal: '58.65', taxInclusive: '449.64', lines: [{ vat: '45.15' }, { vat: '15.00' }] });
  });

  it('refuses bad input and references outside the company', async () => {
    const cases: [Record<string, unknown>, string, string][] = [
      [{ customerId: undefined }, 'customerId', 'customer.required'],
      [{ customerId: bCustomer }, 'customerId', 'customer.notFound'],
      [{ lines: [{ description: 'x', quantity: 'abc', unitPrice: '1' }] }, 'lines.0.quantity', 'line.quantity'],
      [{ lines: [{ description: 'x', quantity: '0', unitPrice: '1' }] }, 'lines.0.quantity', 'line.quantity'],
      [{ lines: [] }, 'lines', 'lines.required'],
      [{ discount: '1000' }, 'discount', 'discount.tooLarge'],
      [{ dueDate: '2026-11-01' }, 'dueDate', 'dueDate.beforeSupply'],
      [{ supplyDate: '2019-01-01', dueDate: '2019-01-02' }, 'supplyDate', 'taxRate.none'],
    ];
    for (const [extra, field, key] of cases) {
      const res = await call(ctx, 'POST', '/api/invoices', { cookie: a.managerCookie, body: invoice(extra) });
      expect(res.status, JSON.stringify(extra)).toBe(400);
      expect(res.body.fields, JSON.stringify(extra)).toMatchObject({ [field]: key });
    }
  });

  it('edits and deletes a draft; deleteOwn covers only one’s own drafts', async () => {
    const id = await draft();
    const edit = await call(ctx, 'PUT', `/api/invoices/${id}`, { cookie: a.managerCookie, body: invoice({ discount: '0', lines: [lines[0]] }) });
    expect(edit.status).toBe(204);
    expect(await get(id)).toMatchObject({ taxExclusive: '301', taxTotal: '45.15', lines: [{ position: 1 }] });

    const entry = await invite(a, 'data_entry');
    const mine = await draft(entry);
    expect((await call(ctx, 'DELETE', `/api/documents/${id}`, { cookie: entry })).status).toBe(403);
    expect((await call(ctx, 'POST', `/api/documents/${mine}/approve`, { cookie: entry })).status).toBe(403);
    expect((await call(ctx, 'DELETE', `/api/documents/${mine}`, { cookie: entry })).status).toBe(204);
    expect((await call(ctx, 'DELETE', `/api/documents/${id}`, { cookie: a.managerCookie })).status).toBe(204);
    expect((await call(ctx, 'GET', `/api/documents/${id}`, { cookie: a.managerCookie })).status).toBe(404);

    const viewer = await invite(a, 'viewer');
    expect((await call(ctx, 'POST', '/api/invoices', { cookie: viewer, body: invoice() })).status).toBe(403);
    expect((await call(ctx, 'GET', '/api/invoices', { cookie: viewer })).status).toBe(200);
  });

  it('is invisible to another company', async () => {
    const id = await draft();
    for (const [method, url] of [
      ['GET', `/api/documents/${id}`],
      ['PUT', `/api/invoices/${id}`],
      ['DELETE', `/api/documents/${id}`],
      ['POST', `/api/documents/${id}/approve`],
      ['GET', `/api/documents/${id}/xml`],
    ] as const) {
      const res = await call(ctx, method, url, { cookie: b.managerCookie, ...(method === 'PUT' ? { body: { ...invoice(), customerId: bCustomer } } : {}) });
      expect(res.status, `${method} ${url}`).toBe(404);
    }
    const listB = await call(ctx, 'GET', '/api/invoices', { cookie: b.managerCookie });
    expect(listB.body.items.map((d: { id: string }) => d.id)).not.toContain(id);
  });
});

describe('approval', () => {
  it('numbers, chains and signs a tax invoice, and ZATCA clears it at once', async () => {
    const unitBefore = await ctx.db.egsUnit.findFirstOrThrow({ where: { tenantId: a.id } });
    const first = await draft();
    const res = await approve(first);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ status: 'CLEARED', number: `${prefix}-000001` });

    const row = await ctx.db.document.findFirstOrThrow({ where: { id: first } });
    expect(row.icv).toBe(unitBefore.icv + 1n);
    expect(row.pih).toBe(unitBefore.pih);
    expect(unitBefore.pih).toBe(INITIAL_PIH);
    expect(row.clearedXml).toContain('cleared by MockZatca');
    expect(row.signedXml).toContain(`<cbc:ID>${prefix}-000001</cbc:ID>`);
    expect(row.issueDate).not.toBeNull();
    expect(mock.documents.get(row.uuid!)?.path).toBe('/invoices/clearance/single');

    const second = await draft();
    expect((await approve(second)).body).toMatchObject({ status: 'CLEARED', number: `${prefix}-000002` });
    const row2 = await ctx.db.document.findFirstOrThrow({ where: { id: second } });
    expect(row2.icv).toBe(row.icv! + 1n);
    expect(row2.pih).toBe(row.invoiceHash);
    const unit = await ctx.db.egsUnit.findFirstOrThrow({ where: { tenantId: a.id } });
    expect(unit.icv).toBe(row2.icv);
    expect(unit.pih).toBe(row2.invoiceHash);

    const doc = await get(first);
    expect(doc).toMatchObject({ status: 'CLEARED', approvedBy: 'مدير اختبار', icv: row.icv!.toString(), balance: { available: '449.64' } });
    expect(doc.events.map((e: { action: string }) => e.action)).toEqual(['document.created', 'document.approved', 'document.cleared']);
    expect(JSON.stringify(doc)).not.toMatch(/signedXml|clearedXml|privateKey/);

    const xml = await call(ctx, 'GET', `/api/documents/${first}/xml`, { cookie: a.managerCookie });
    expect(xml.status).toBe(200);
    expect(String(xml.body)).toContain('cleared by MockZatca');
  });

  it('never changes an issued document: not through the API, not in the database', async () => {
    const id = await draft();
    await approve(id);
    expect((await call(ctx, 'PUT', `/api/invoices/${id}`, { cookie: a.managerCookie, body: invoice() })).status).toBe(409);
    expect((await call(ctx, 'DELETE', `/api/documents/${id}`, { cookie: a.managerCookie })).status).toBe(409);
    expect((await approve(id)).status).toBe(409);

    await expect(ctx.db.document.update({ where: { id }, data: { taxInclusive: '1.00' } })).rejects.toThrow();
    await expect(ctx.db.document.update({ where: { id }, data: { status: 'REJECTED' } })).rejects.toThrow();
    await expect(ctx.db.document.delete({ where: { id } })).rejects.toThrow();
    const line = await ctx.db.documentLine.findFirstOrThrow({ where: { documentId: id } });
    await expect(ctx.db.documentLine.update({ where: { id: line.id }, data: { unitPrice: '1' } })).rejects.toThrow();
    await expect(ctx.db.documentLine.delete({ where: { id: line.id } })).rejects.toThrow();
  });

  it('never signs lines other than the ones it keeps when a save races the approval', async () => {
    for (let round = 0; round < 4; round++) {
      const before = `قبل ${unique()}`;
      const after = `بعد ${unique()}`;
      const id = await draft(a.managerCookie, invoice({ lines: [{ description: before, quantity: '1', unitPrice: '10' }] }));
      const [, approval] = await Promise.all([
        call(ctx, 'PUT', `/api/invoices/${id}`, { cookie: a.managerCookie, body: invoice({ lines: [{ description: after, quantity: '3', unitPrice: '20' }] }) }),
        approve(id),
      ]);
      const doc = await get(id);
      if (doc.status === 'DRAFT') {
        // The save came first: approval refused to sign what it had not read.
        expect([400, 409]).toContain(approval.status);
        continue;
      }
      const xml = (await ctx.app.inject({ method: 'GET', url: `/api/documents/${id}/xml`, headers: { cookie: a.managerCookie } })).body;
      const stored = doc.lines.map((l: { description: string }) => l.description);
      expect(stored).toHaveLength(1);
      expect(xml).toContain(stored[0]);
      expect(xml).not.toContain(stored[0] === before ? after : before);
    }
  });

  it('reports a simplified invoice in the background', async () => {
    const id = await draft(a.managerCookie, invoice({ profile: 'SIMPLIFIED', customerId: undefined, discount: '0' }));
    const res = await approve(id);
    expect(res.status).toBe(200);
    const doc = await get(id);
    expect(doc.status).toBe('REPORTED');
    expect(mock.documents.get((await ctx.db.document.findFirstOrThrow({ where: { id } })).uuid!)?.path).toBe('/invoices/reporting/single');
  });

  it('keeps a rejected document in the chain, with ZATCA’s messages', async () => {
    const id = await draft();
    mock.failNext('/invoices/clearance/single', 400, 'BR-KSA-TEST', 'Test rejection');
    expect((await approve(id)).body.status).toBe('REJECTED');
    const rejected = await ctx.db.document.findFirstOrThrow({ where: { id } });
    expect(rejected.zatcaErrors).toEqual([{ code: 'BR-KSA-TEST', message: 'Test rejection' }]);
    const doc = await get(id);
    expect(doc.status).toBe('REJECTED');

    const next = await draft();
    await approve(next);
    const row = await ctx.db.document.findFirstOrThrow({ where: { id: next } });
    expect(row.icv).toBe(rejected.icv! + 1n);
    expect(row.pih).toBe(rejected.invoiceHash);

    const tab = await call(ctx, 'GET', '/api/invoices?tab=rejected', { cookie: a.managerCookie });
    expect(tab.body.items.map((d: { id: string }) => d.id)).toContain(id);
    expect(tab.body.counts.rejected).toBeGreaterThanOrEqual(1);
  });

  it('tries again later when ZATCA is unavailable', async () => {
    const id = await draft(a.managerCookie, invoice({ profile: 'SIMPLIFIED', customerId: undefined, discount: '0' }));
    mock.failNext('/invoices/reporting/single', 503, 'Unavailable', 'Service unavailable');
    await approve(id);
    let row = await ctx.db.document.findFirstOrThrow({ where: { id } });
    expect(row).toMatchObject({ status: 'ISSUED', attempts: 1, zatcaStatus: 503 });
    expect(row.nextAttemptAt!.getTime()).toBeGreaterThan(Date.now());

    const pending = await call(ctx, 'GET', '/api/invoices?tab=pending', { cookie: a.managerCookie });
    expect(pending.body.items.map((d: { id: string }) => d.id)).toContain(id);

    await ctx.app.get(SubmissionService).sweep(new Date(Date.now() + 2 * 3600_000));
    row = await ctx.db.document.findFirstOrThrow({ where: { id } });
    expect(row).toMatchObject({ status: 'REPORTED', attempts: 2, zatcaStatus: 200 });
  });

  it('reports a tax invoice when ZATCA has switched clearance off (303)', async () => {
    mock.clearanceOff = true;
    try {
      const id = await draft();
      expect((await approve(id)).body.status).toBe('REPORTED');
    } finally {
      mock.clearanceOff = false;
    }
  });

  it('refuses to issue without an invoice code, a ZATCA link or a complete buyer address', async () => {
    const res = await approve(await draft(b.managerCookie, invoice({ customerId: bCustomer })), b.managerCookie);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('zatca.notLinked');

    const c = await createCompany(ctx, adminCookie);
    await completeCompany(ctx, c, { prefix: null });
    const cCustomer = await newCustomer(c);
    const noCode = await approve(await draft(c.managerCookie, invoice({ customerId: cCustomer })), c.managerCookie);
    expect(noCode.status).toBe(400);
    expect(noCode.body.error).toBe('invoice.prefixMissing');

    const noAddress = await newCustomer(a, customerBody({ street: undefined, district: undefined }));
    const res2 = await approve(await draft(a.managerCookie, invoice({ customerId: noAddress })));
    expect(res2.status).toBe(400);
    expect(res2.body).toMatchObject({ error: 'customer.addressIncomplete', fields: { street: 'required', district: 'required' } });
    // Nothing was consumed.
    const unit = await ctx.db.egsUnit.findFirstOrThrow({ where: { tenantId: a.id } });
    const last = await ctx.db.document.findFirstOrThrow({ where: { tenantId: a.id, icv: unit.icv } });
    expect(last.status).not.toBe('DRAFT');
  });

  it('locks the invoice code and first number once the company has issued a document', async () => {
    const numbering = (body: Record<string, unknown>) => call(ctx, 'PUT', '/api/company/profile/numbering', { cookie: a.managerCookie, body });
    expect((await call(ctx, 'GET', '/api/company/profile', { cookie: a.managerCookie })).body.numberingLocked).toBe(true);
    // Saving the same values is fine; changing either is refused.
    expect((await numbering({ invoicePrefix: prefix, invoiceNumberStart: 1 })).status).toBe(204);
    for (const body of [{ invoicePrefix: 'ZZ9' }, { invoicePrefix: prefix, invoiceNumberStart: 50 }]) {
      const changed = await numbering(body);
      expect(changed.status).toBe(400);
      expect(changed.body.fields).toMatchObject({ invoicePrefix: 'invoicePrefix.locked' });
    }
  });
});

describe('credit and debit notes', () => {
  let original: string;

  beforeAll(async () => {
    original = await draft();
    expect((await approve(original)).body.status).toBe('CLEARED');
  });

  it('only on an accepted invoice, never above what is left of it', async () => {
    const draftInvoice = await draft();
    const onDraft = await call(ctx, 'POST', '/api/notes', { cookie: a.managerCookie, body: { kind: 'CREDIT', originalId: draftInvoice, noteType: 'RETURN', reason: 'مرتجع بضاعة', lines } });
    expect(onDraft.status).toBe(400);
    expect(onDraft.body.fields).toMatchObject({ originalId: 'original.notAccepted' });

    const noType = await call(ctx, 'POST', '/api/notes', { cookie: a.managerCookie, body: { kind: 'CREDIT', originalId: original, reason: 'مرتجع', lines } });
    expect(noType.body.fields).toMatchObject({ noteType: 'noteType.required' });

    // 449.64 is the whole invoice; the note's own lines total 461.14 (no discount): too much.
    const tooMuch = await call(ctx, 'POST', '/api/notes', { cookie: a.managerCookie, body: { kind: 'CREDIT', originalId: original, noteType: 'RETURN', reason: 'مرتجع بضاعة', lines } });
    expect(tooMuch.status).toBe(400);
    expect(tooMuch.body.error).toBe('note.exceedsAvailable');

    const fromB = await call(ctx, 'POST', '/api/notes', { cookie: b.managerCookie, body: { kind: 'CREDIT', originalId: original, noteType: 'RETURN', reason: 'مرتجع بضاعة', lines: [lines[1]] } });
    expect(fromB.status).toBe(400);
  });

  it('issues a credit note against the invoice and updates its balance', async () => {
    const created = await call(ctx, 'POST', '/api/notes', {
      cookie: a.managerCookie,
      body: { kind: 'CREDIT', originalId: original, noteType: 'RETURN', reason: 'مرتجع بضاعة', lines: [{ description: 'مرتجع', quantity: '1', unitPrice: '100' }] },
    });
    expect(created.status).toBe(201);
    const res = await approve(created.body.id);
    expect(res.body).toMatchObject({ status: 'CLEARED', number: `${prefix}-CN-000001` });
    const row = await ctx.db.document.findFirstOrThrow({ where: { id: created.body.id } });
    expect(row.signedXml).toContain('<cbc:InvoiceTypeCode name="0100000">381</cbc:InvoiceTypeCode>');
    expect(row.signedXml).toContain(`<cbc:ID>${(await get(original)).number}</cbc:ID>`);

    const invoiceNow = await get(original);
    expect(invoiceNow.balance).toEqual({ total: '449.64', credited: '115.00', debited: '0.00', available: '334.64' });
    expect(invoiceNow.notes).toHaveLength(1);

    const debit = await call(ctx, 'POST', '/api/notes', { cookie: a.managerCookie, body: { kind: 'DEBIT', originalId: original, reason: 'فرق سعر', lines: [{ description: 'فرق', quantity: '1', unitPrice: '10' }] } });
    expect((await approve(debit.body.id)).body).toMatchObject({ status: 'CLEARED', number: `${prefix}-DN-000001` });
    expect((await get(original)).balance.available).toBe('346.14');

    const list = await call(ctx, 'GET', '/api/notes?kind=CREDIT', { cookie: a.managerCookie });
    expect(list.body.items.map((n: { id: string }) => n.id)).toEqual([created.body.id]);
    const byType = await call(ctx, 'GET', '/api/notes?noteType=DISCOUNT', { cookie: a.managerCookie });
    expect(byType.body.items).toHaveLength(0);
  });
});
