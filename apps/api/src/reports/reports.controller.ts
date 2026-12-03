import { Controller, Get, Param, Query } from '@nestjs/common';
import type { Prisma } from '@zatca/db';
import { reportKinds, reportQuerySchema, type ReportQuery } from '@zatca/shared';
import { dec } from '@zatca/zatca';
import type { TenantAuth } from '../auth/auth.types.js';
import { RequirePermissions, Tenant } from '../auth/decorators.js';
import { DatabaseService } from '../common/database.service.js';
import { notFound } from '../common/errors.js';
import { parse } from '../common/validate.js';
import { isoOf, toDate } from '../documents/documents.service.js';
import { paging } from '../masterdata/paging.js';
import { VALID } from '../receipts/balances.js';

const KIND = { invoices: 'INVOICE', credit: 'CREDIT', debit: 'DEBIT' } as const;

const DOC_FIELDS = {
  id: true,
  kind: true,
  profile: true,
  status: true,
  number: true,
  issueDate: true,
  noteType: true,
  reason: true,
  taxExclusive: true,
  taxTotal: true,
  taxInclusive: true,
  customer: { select: { id: true, nameAr: true, nameEn: true, vatNumber: true } },
  original: { select: { id: true, number: true } },
} satisfies Prisma.DocumentSelect;

const money = (v: Prisma.Decimal | null | undefined) => dec((v ?? 0).toString()).toFixed(2);

/**
 * Reports (docs/UI_PLAN.md §3.8, APEX P29/P110/P111/P67 + the approved VAT summary). Only documents
 * the customer may hold count: a tax one once cleared by ZATCA, a simplified one from issue; dated
 * by their issue date (KSA). Each list report is paged, with totals over the whole period.
 */
@Controller('reports')
@RequirePermissions('reports.view')
export class ReportsController {
  constructor(private readonly db: DatabaseService) {}

  /** The customer filter's list (reports.view alone is enough to read the reports). */
  @Get('options/customers')
  customers(@Tenant() auth: TenantAuth) {
    return this.db.tenant(auth.tenantId).customer.findMany({ select: { id: true, nameAr: true, nameEn: true }, orderBy: { nameAr: 'asc' }, take: 5000 });
  }

  @Get(':report')
  async report(@Param('report') report: string, @Query() query: unknown, @Tenant() auth: TenantAuth) {
    if (!(reportKinds as readonly string[]).includes(report)) throw notFound();
    const q = parse(reportQuerySchema, query);
    if (report === 'receipts') return this.receipts(auth, q);
    if (report === 'vat') return this.vat(auth, q);
    return this.documents(auth, q, KIND[report as keyof typeof KIND]);
  }

  private period(q: ReportQuery, field: 'issueDate' | 'date') {
    const range = { ...(q.from ? { gte: toDate(q.from) } : {}), ...(q.to ? { lte: toDate(q.to) } : {}) };
    return Object.keys(range).length ? { [field]: range } : {};
  }

  private async documents(auth: TenantAuth, q: ReportQuery, kind: 'INVOICE' | 'CREDIT' | 'DEBIT') {
    const db = this.db.tenant(auth.tenantId);
    const where: Prisma.DocumentWhereInput = {
      kind,
      AND: [VALID],
      ...this.period(q, 'issueDate'),
      ...(q.customerId ? { customerId: q.customerId } : {}),
      ...(q.profile ? { profile: q.profile } : {}),
      ...(kind === 'CREDIT' && q.noteType ? { noteType: q.noteType } : {}),
      ...(q.q ? { OR: [{ number: { contains: q.q } }, { customer: { nameAr: { contains: q.q } } }, { customer: { nameEn: { contains: q.q } } }, { original: { number: { contains: q.q } } }] } : {}),
    };
    const [rows, sums] = await Promise.all([
      db.document.findMany({ where, select: DOC_FIELDS, orderBy: [{ issueDate: 'asc' }, { issuedAt: 'asc' }, { id: 'asc' }], ...paging(q.page, q.pageSize) }),
      db.document.aggregate({ where, _count: { _all: true }, _sum: { taxExclusive: true, taxTotal: true, taxInclusive: true } }),
    ]);
    return {
      items: rows.map(({ issueDate, taxExclusive, taxTotal, taxInclusive, ...r }) => ({
        ...r,
        issueDate: issueDate ? isoOf(issueDate) : null,
        taxExclusive: money(taxExclusive),
        taxTotal: money(taxTotal),
        taxInclusive: money(taxInclusive),
      })),
      total: sums._count._all,
      page: q.page,
      pageSize: q.pageSize,
      sums: { taxExclusive: money(sums._sum.taxExclusive), taxTotal: money(sums._sum.taxTotal), taxInclusive: money(sums._sum.taxInclusive) },
    };
  }

  private async receipts(auth: TenantAuth, q: ReportQuery) {
    const db = this.db.tenant(auth.tenantId);
    const where: Prisma.ReceiptWhereInput = {
      ...this.period(q, 'date'),
      ...(q.customerId ? { customerId: q.customerId } : {}),
      ...(q.q ? { OR: [{ number: { contains: q.q } }, { invoice: { number: { contains: q.q } } }, { customer: { nameAr: { contains: q.q } } }, { customer: { nameEn: { contains: q.q } } }] } : {}),
    };
    const [rows, sums] = await Promise.all([
      db.receipt.findMany({
        where,
        select: { id: true, number: true, date: true, amount: true, paymentMethod: true, bankName: true, description: true, customer: { select: { id: true, nameAr: true, nameEn: true } }, invoice: { select: { id: true, number: true } } },
        orderBy: [{ date: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        ...paging(q.page, q.pageSize),
      }),
      db.receipt.aggregate({ where, _count: { _all: true }, _sum: { amount: true } }),
    ]);
    return {
      items: rows.map(({ date, amount, ...r }) => ({ ...r, date: isoOf(date), amount: money(amount) })),
      total: sums._count._all,
      page: q.page,
      pageSize: q.pageSize,
      sums: { amount: money(sums._sum.amount) },
    };
  }

  /**
   * VAT summary for the period (approved 2026-12-02): sales, plus debit notes, minus credit notes —
   * by invoice type, to help prepare the VAT return. Every line is standard-rated (category S).
   */
  private async vat(auth: TenantAuth, q: ReportQuery) {
    const db = this.db.tenant(auth.tenantId);
    const groups = await db.document.groupBy({
      by: ['kind', 'profile'],
      where: { AND: [VALID], ...this.period(q, 'issueDate') },
      _count: { _all: true },
      _sum: { taxExclusive: true, taxTotal: true, taxInclusive: true },
    });
    const rows = (['INVOICE', 'DEBIT', 'CREDIT'] as const).flatMap((kind) =>
      (['STANDARD', 'SIMPLIFIED'] as const).map((profile) => {
        const g = groups.find((x) => x.kind === kind && x.profile === profile);
        return { kind, profile, count: g?._count._all ?? 0, taxExclusive: money(g?._sum.taxExclusive), taxTotal: money(g?._sum.taxTotal), taxInclusive: money(g?._sum.taxInclusive) };
      }),
    );
    const net = (field: 'taxExclusive' | 'taxTotal' | 'taxInclusive') =>
      rows.reduce((acc, r) => (r.kind === 'CREDIT' ? acc.minus(dec(r[field])) : acc.plus(dec(r[field]))), dec(0)).toFixed(2);
    return { rows, net: { taxExclusive: net('taxExclusive'), taxTotal: net('taxTotal'), taxInclusive: net('taxInclusive') } };
  }
}
