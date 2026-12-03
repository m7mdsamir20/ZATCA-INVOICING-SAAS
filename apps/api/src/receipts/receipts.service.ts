import { Injectable } from '@nestjs/common';
import { Prisma, type TenantDb } from '@zatca/db';
import type { Paged, ReceiptInput, ReceiptListQuery } from '@zatca/shared';
import { dec } from '@zatca/zatca';
import type { TenantAuth } from '../auth/auth.types.js';
import { AuditService } from '../common/audit.service.js';
import { DatabaseService } from '../common/database.service.js';
import { badRequest, notFound } from '../common/errors.js';
import { riyadhToday } from '../company/tax-rates.controller.js';
import { isoOf, toDate } from '../documents/documents.service.js';
import { nextNumber } from '../documents/issue.service.js';
import { PdfRenderer } from '../documents/print/pdf.renderer.js';
import { logoUri, PrintService } from '../documents/print/print.service.js';
import { missingRef, paging } from '../masterdata/paging.js';
import { invoiceDues, VALID } from './balances.js';
import { renderReceiptHtml } from './receipt-template.js';

const LIST_FIELDS = {
  id: true,
  number: true,
  date: true,
  amount: true,
  paymentMethod: true,
  bankName: true,
  description: true,
  createdAt: true,
  customer: { select: { id: true, nameAr: true, nameEn: true } },
  invoice: { select: { id: true, number: true } },
} satisfies Prisma.ReceiptSelect;

type Row = Prisma.ReceiptGetPayload<{ select: typeof LIST_FIELDS }>;
const item = ({ date, amount, ...row }: Row) => ({ ...row, date: isoOf(date), amount: amount.toFixed(2) });

/**
 * Receipt vouchers (APEX P96, docs/UI_PLAN.md §3.4): a customer's payment on one of its valid
 * invoices, never more than what is still due on it. Registered once; there is no edit or delete.
 */
@Injectable()
export class ReceiptsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly print: PrintService,
    private readonly renderer: PdfRenderer,
  ) {}

  async list(auth: TenantAuth, query: ReceiptListQuery) {
    const db = this.db.tenant(auth.tenantId);
    const and: Prisma.ReceiptWhereInput[] = [];
    if (query.customerId) and.push({ customerId: query.customerId });
    if (query.invoiceId) and.push({ invoiceId: query.invoiceId });
    if (query.paymentMethod) and.push({ paymentMethod: query.paymentMethod });
    if (query.from) and.push({ date: { gte: toDate(query.from) } });
    if (query.to) and.push({ date: { lte: toDate(query.to) } });
    if (query.q) {
      and.push({
        OR: [
          { number: { contains: query.q } },
          { description: { contains: query.q } },
          { invoice: { number: { contains: query.q } } },
          { customer: { nameAr: { contains: query.q } } },
          { customer: { nameEn: { contains: query.q } } },
        ],
      });
    }
    const where: Prisma.ReceiptWhereInput = { AND: and };
    const [rows, total] = await Promise.all([
      db.receipt.findMany({ where, select: LIST_FIELDS, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }], ...paging(query.page, query.pageSize) }),
      db.receipt.count({ where }),
    ]);
    const result: Paged<ReturnType<typeof item>> = { items: rows.map(item), total, page: query.page, pageSize: query.pageSize };
    return result;
  }

  async get(auth: TenantAuth, id: string) {
    const db = this.db.tenant(auth.tenantId);
    const receipt = await db.receipt.findFirst({ where: { id }, select: { ...LIST_FIELDS, bankIban: true, createdById: true } });
    if (!receipt) throw notFound();
    const { createdById, ...rest } = receipt;
    const by = createdById ? await db.user.findFirst({ where: { id: createdById }, select: { name: true } }) : null;
    return { ...item(rest), bankIban: rest.bankIban, createdBy: by?.name ?? null };
  }

  /** The customer's valid invoices that still have something due, newest first, with paid and due. */
  async dueInvoices(auth: TenantAuth, customerId: string) {
    const db = this.db.tenant(auth.tenantId);
    const invoices = await db.document.findMany({
      where: { kind: 'INVOICE', customerId, AND: [VALID] },
      select: { id: true, number: true, issueDate: true, taxInclusive: true },
      orderBy: [{ issuedAt: 'desc' }, { id: 'desc' }],
      take: 5000,
    });
    const dues = await invoiceDues(db, invoices);
    return invoices
      .map((i) => ({ id: i.id, number: i.number, issueDate: i.issueDate ? isoOf(i.issueDate) : null, ...dues.get(i.id)! }))
      .filter((i) => dec(i.due).gt(0));
  }

  async create(auth: TenantAuth, input: ReceiptInput) {
    const tenantId = auth.tenantId;
    const db = this.db.tenant(tenantId);
    if (input.date > riyadhToday()) throw badRequest('validation', { date: 'date.future' });
    const company = await db.tenant.findFirst({ where: { id: tenantId }, select: { invoicePrefix: true } });
    if (!company?.invoicePrefix) throw badRequest('invoice.prefixMissing');
    if (!(await db.customer.findFirst({ where: { id: input.customerId }, select: { id: true } }))) throw missingRef('customerId', 'customer.notFound');
    const invoice = await db.document.findFirst({
      where: { id: input.invoiceId, kind: 'INVOICE', customerId: input.customerId, AND: [VALID] },
      select: { id: true },
    });
    if (!invoice) throw missingRef('invoiceId', 'invoice.notDue');
    const bank =
      input.paymentMethod === 'BANK_TRANSFER' ? await db.bankAccount.findFirst({ select: { bankName: true, iban: true } }) : null;
    if (input.paymentMethod === 'BANK_TRANSFER' && !bank) throw badRequest('validation', { paymentMethod: 'bank.missing' });

    const receipt = await db.$transaction(async (tx) => {
      // The invoice row: receipts and credit notes on it go one at a time (issue.service.ts locks it
      // too), so two payments can never both fit in the same remaining amount.
      const [locked] = await tx.$queryRaw<{ taxInclusive: Prisma.Decimal }[]>`SELECT taxInclusive FROM Document WHERE id = ${invoice.id} AND tenantId = ${tenantId} FOR UPDATE`;
      if (!locked) throw notFound();
      const due = (await invoiceDues(tx, [{ id: invoice.id, taxInclusive: new Prisma.Decimal(locked.taxInclusive.toString()) }])).get(invoice.id)!;
      if (dec(input.amount).gt(dec(due.due))) throw badRequest('validation', { amount: 'receipt.exceedsDue' });
      const number = await nextNumber(tx, tenantId, 'RECEIPT', company.invoicePrefix!, 1);
      return tx.receipt.create({
        data: {
          tenantId,
          number,
          date: toDate(input.date),
          customerId: input.customerId,
          invoiceId: invoice.id,
          amount: input.amount,
          paymentMethod: input.paymentMethod,
          bankName: bank?.bankName ?? null,
          bankIban: bank?.iban ?? null,
          description: input.description,
          createdById: auth.userId,
        },
        select: { id: true, number: true },
      });
    });
    await this.audit.log({
      tenantId,
      actorId: auth.userId,
      action: 'receipt.created',
      entityType: 'Receipt',
      entityId: receipt.id,
      meta: { number: receipt.number, invoiceId: invoice.id, amount: dec(input.amount).toFixed(2) },
      ip: auth.ip,
    });
    return receipt;
  }

  /** The printed voucher: the company as it is today (a voucher is not a tax document). */
  async pdf(auth: TenantAuth, id: string): Promise<{ number: string; pdf: Buffer }> {
    this.print.limit(auth.userId);
    const db = this.db.tenant(auth.tenantId);
    const r = await db.receipt.findFirst({
      where: { id },
      include: { customer: { select: { nameAr: true, nameEn: true, vatNumber: true } }, invoice: { select: { number: true, issueDate: true } } },
    });
    if (!r) throw notFound();
    const [company, logo] = await Promise.all([db.tenant.findFirstOrThrow({ where: { id: auth.tenantId } }), db.companyLogo.findFirst({ select: { mimeType: true, data: true } })]);
    const html = renderReceiptHtml({
      number: r.number,
      date: isoOf(r.date),
      amount: r.amount.toFixed(2),
      paymentMethod: r.paymentMethod,
      bankName: r.bankName,
      bankIban: r.bankIban,
      description: r.description,
      invoice: { number: r.invoice.number ?? '', issueDate: r.invoice.issueDate ? isoOf(r.invoice.issueDate) : null },
      customer: r.customer,
      company: companyParty(company),
      logo: logoUri(logo),
      fontCss: this.renderer.fonts(),
    });
    return { number: r.number, pdf: await this.renderer.render(html) };
  }
}

type Company = NonNullable<Awaited<ReturnType<TenantDb['tenant']['findFirst']>>>;

const companyParty = (c: Company) => ({
  nameAr: c.nameAr,
  nameEn: c.nameEn,
  vatNumber: c.vatNumber,
  crNumber: c.crNumber,
  address: { street: c.street, streetEn: c.streetEn, district: c.district, city: c.city, cityEn: c.cityEn, buildingNumber: c.buildingNumber, postalCode: c.postalCode },
});
