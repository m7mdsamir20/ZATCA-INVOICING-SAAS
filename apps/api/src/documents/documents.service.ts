import { Injectable } from '@nestjs/common';
import { Prisma, type TenantDb } from '@zatca/db';
import type { DocumentLineInput, DocumentListQuery, DocumentPreviewInput, InvoiceInput, NoteInput, Paged } from '@zatca/shared';
import { computeTotals, dec } from '@zatca/zatca';
import type { TenantAuth } from '../auth/auth.types.js';
import { AuditService } from '../common/audit.service.js';
import { DatabaseService } from '../common/database.service.js';
import { badRequest, conflict, forbidden, notFound } from '../common/errors.js';
import { riyadhToday } from '../company/tax-rates.controller.js';
import { missingRef, paging } from '../masterdata/paging.js';
import { invoiceDues } from '../receipts/balances.js';
import { ACCEPTED, isValidDocument, LIVE } from './statuses.js';

export const toDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
export const isoOf = (date: Date) => date.toISOString().slice(0, 10);

export { ACCEPTED, LIVE } from './statuses.js';

const TABS: Record<NonNullable<DocumentListQuery['tab']>, Prisma.DocumentWhereInput> = {
  review: { status: 'DRAFT' },
  pending: { status: 'ISSUED' },
  accepted: { status: { in: ACCEPTED } },
  rejected: { status: 'REJECTED' },
};

const LIST_FIELDS = {
  id: true,
  kind: true,
  profile: true,
  status: true,
  number: true,
  supplyDate: true,
  issueDate: true,
  noteType: true,
  reason: true,
  taxExclusive: true,
  taxTotal: true,
  taxInclusive: true,
  zatcaWarnings: true,
  createdAt: true,
  customer: { select: { id: true, nameAr: true, nameEn: true } },
  original: { select: { id: true, number: true } },
} satisfies Prisma.DocumentSelect;

type ListRow = Prisma.DocumentGetPayload<{ select: typeof LIST_FIELDS }>;

const listItem = ({ zatcaWarnings, supplyDate, issueDate, ...row }: ListRow) => ({
  ...row,
  supplyDate: isoOf(supplyDate),
  issueDate: issueDate ? isoOf(issueDate) : null,
  withWarnings: Array.isArray(zatcaWarnings) && zatcaWarnings.length > 0,
});

export interface Totals {
  vatRate: string;
  discount: string;
  lineExtension: string;
  taxExclusive: string;
  taxTotal: string;
  taxInclusive: string;
  lines: { net: string; vat: string; total: string }[];
}

/**
 * Totals of a document, computed here with computeTotals (packages/zatca) exactly as they will be
 * in the signed XML. Every line takes the document's rate (standard-rated, category S).
 */
export function totalsOf(lines: Pick<DocumentLineInput, 'quantity' | 'unitPrice'>[], vatRate: string, discount: string): Totals {
  if (lines.length === 0) {
    return { vatRate, discount: '0.00', lineExtension: '0.00', taxExclusive: '0.00', taxTotal: '0.00', taxInclusive: '0.00', lines: [] };
  }
  const amount = dec(discount);
  let t: ReturnType<typeof computeTotals>;
  try {
    t = computeTotals({
      lines: lines.map((l) => ({ name: '-', quantity: l.quantity, unitPrice: l.unitPrice, vatCategory: 'S' as const, vatRate })),
      discounts: amount.gt(0) ? [{ amount, reason: 'Discount', vatCategory: 'S' as const, vatRate }] : [],
    });
  } catch {
    // The only input computeTotals can still refuse after validation: a discount above the lines.
    throw badRequest('validation', { discount: 'discount.tooLarge' });
  }
  return {
    vatRate,
    discount: t.allowanceTotal.toFixed(2),
    lineExtension: t.lineExtension.toFixed(2),
    taxExclusive: t.taxExclusive.toFixed(2),
    taxTotal: t.taxTotal.toFixed(2),
    taxInclusive: t.taxInclusive.toFixed(2),
    lines: t.lines.map((l) => ({ net: l.net.toFixed(2), vat: l.vat.toFixed(2), total: l.total.toFixed(2) })),
  };
}

/** The company's VAT rate in effect on a date (docs/UI_PLAN.md §3.9: rates by "effective from"). */
export async function rateOn(db: TenantDb, date: Date): Promise<string> {
  const rate = await db.taxRate.findFirst({ where: { effectiveFrom: { lte: date } }, orderBy: { effectiveFrom: 'desc' }, select: { ratePercent: true } });
  if (!rate || !rate.ratePercent.gt(0)) throw badRequest('validation', { supplyDate: 'taxRate.none' });
  return rate.ratePercent.toFixed(2);
}

const lineRows = (tenantId: string, documentId: string, lines: DocumentLineInput[], totals: Totals) =>
  lines.map((l, i) => ({
    tenantId,
    documentId,
    position: i + 1,
    description: l.description,
    quantity: l.quantity,
    unitPrice: l.unitPrice,
    ...totals.lines[i]!,
  }));

const totalsData = (t: Totals) => ({
  vatRate: t.vatRate,
  discount: t.discount,
  lineExtension: t.lineExtension,
  taxExclusive: t.taxExclusive,
  taxTotal: t.taxTotal,
  taxInclusive: t.taxInclusive,
});

/**
 * Sales invoices and credit/debit notes while they are drafts ("under review"), and reading them.
 * Approval (numbering, signing, sending to ZATCA) is IssueService. Another company's document is
 * "not found" (the tenant-scoped client).
 */
@Injectable()
export class DocumentsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  async list(auth: TenantAuth, query: DocumentListQuery, kinds: ('INVOICE' | 'CREDIT' | 'DEBIT')[]) {
    const db = this.db.tenant(auth.tenantId);
    const base: Prisma.DocumentWhereInput = { kind: { in: kinds } };
    const and: Prisma.DocumentWhereInput[] = [base];
    if (query.kind && kinds.includes(query.kind)) and.push({ kind: query.kind });
    if (query.tab) and.push(TABS[query.tab]);
    if (query.status) and.push({ status: query.status });
    if (query.profile) and.push({ profile: query.profile });
    if (query.noteType) and.push({ noteType: query.noteType });
    if (query.customerId) and.push({ customerId: query.customerId });
    if (query.from) and.push({ supplyDate: { gte: toDate(query.from) } });
    if (query.to) and.push({ supplyDate: { lte: toDate(query.to) } });
    if (query.q) {
      and.push({
        OR: [
          { number: { contains: query.q } },
          { customer: { nameAr: { contains: query.q } } },
          { customer: { nameEn: { contains: query.q } } },
          { customer: { vatNumber: { contains: query.q } } },
          { original: { number: { contains: query.q } } },
        ],
      });
    }
    const where: Prisma.DocumentWhereInput = { AND: and };
    const countsBase: Prisma.DocumentWhereInput = query.kind && kinds.includes(query.kind) ? { ...base, kind: query.kind } : base;
    const [rows, total, byStatus] = await Promise.all([
      db.document.findMany({ where, select: LIST_FIELDS, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...paging(query.page, query.pageSize) }),
      db.document.count({ where }),
      db.document.groupBy({ by: ['status'], where: countsBase, _count: { _all: true } }),
    ]);
    const count = (status: string) => byStatus.find((s) => s.status === status)?._count._all ?? 0;
    // Paid and remaining of each valid invoice on the page (docs/UI_PLAN.md §3.4).
    const dues = await invoiceDues(db, rows.filter((r) => r.kind === 'INVOICE' && isValidDocument(r)));
    const result: Paged<ReturnType<typeof listItem> & { payment: { paid: string; due: string } | null }> & { counts: Record<string, number> } = {
      items: rows.map((r) => {
        const d = dues.get(r.id);
        return { ...listItem(r), payment: d ? { paid: d.paid, due: d.due } : null };
      }),
      total,
      page: query.page,
      pageSize: query.pageSize,
      counts: { review: count('DRAFT'), pending: count('ISSUED'), rejected: count('REJECTED') },
    };
    return result;
  }

  async get(auth: TenantAuth, id: string) {
    const db = this.db.tenant(auth.tenantId);
    const doc = await db.document.findFirst({
      where: { id},
      omit: { signedXml: true, clearedXml: true, claimedUntil: true, pih: true },
      include: {
        lines: { orderBy: { position: 'asc' }, omit: { tenantId: true, documentId: true } },
        customer: { select: { id: true, type: true, nameAr: true, nameEn: true, vatNumber: true } },
        project: { select: { id: true, name: true } },
        purchaseOrder: { select: { id: true, number: true } },
        original: { select: { id: true, number: true, issueDate: true, taxInclusive: true } },
        notes: {
          select: { id: true, kind: true, number: true, status: true, noteType: true, taxInclusive: true, createdAt: true },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!doc) throw notFound();

    const events = await db.auditLog.findMany({
      where: { entityType: 'Document', entityId: id },
      select: { action: true, actorId: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
      take: 100,
    });
    const people = [...new Set([doc.createdById, doc.approvedById, ...events.map((e) => e.actorId)].filter((v): v is string => Boolean(v)))];
    const users = people.length ? await db.user.findMany({ where: { id: { in: people } }, select: { id: true, name: true } }) : [];
    const nameOf = (userId: string | null) => (userId ? (users.find((u) => u.id === userId)?.name ?? null) : null);

    const { icv, supplyDate, dueDate, issueDate, original, ...rest } = doc;
    return {
      ...rest,
      icv: icv === null ? null : icv.toString(),
      supplyDate: isoOf(supplyDate),
      dueDate: isoOf(dueDate),
      issueDate: issueDate ? isoOf(issueDate) : null,
      original: original ? { ...original, issueDate: original.issueDate ? isoOf(original.issueDate) : null } : null,
      createdBy: nameOf(doc.createdById),
      approvedBy: nameOf(doc.approvedById),
      events: events.map((e) => ({ action: e.action, at: e.createdAt, by: nameOf(e.actorId) })),
      /** Invoices: what credit notes may still take (docs/UI_PLAN.md §3.3). */
      balance: doc.kind === 'INVOICE' ? await creditBalance(db, doc.id, doc.taxInclusive) : null,
      /** Valid invoices: total after notes, paid by receipts, still due (UI_PLAN §3.4). */
      payment: doc.kind === 'INVOICE' && isValidDocument(doc) ? ((await invoiceDues(db, [doc])).get(doc.id) ?? null) : null,
    };
  }

  // ── Invoices ──────────────────────────────────────────────────────────────

  async createInvoice(auth: TenantAuth, input: InvoiceInput) {
    const db = this.db.tenant(auth.tenantId);
    const { data, lines, totals } = await this.invoiceDraft(auth, db, input);
    const doc = await db.document.create({
      data: {
        ...data,
        tenantId: auth.tenantId,
        kind: 'INVOICE',
        createdById: auth.userId,
        lines: { create: lineRows(auth.tenantId, '', lines, totals).map(({ documentId: _, ...row }) => row) },
      },
      select: { id: true },
    });
    await this.log(auth, 'document.created', doc.id, { kind: 'INVOICE' });
    return { id: doc.id };
  }

  async updateInvoice(auth: TenantAuth, id: string, input: InvoiceInput) {
    const db = this.db.tenant(auth.tenantId);
    await this.draftOf(db, auth, id, ['INVOICE']);
    const { data, lines, totals } = await this.invoiceDraft(auth, db, input);
    await this.replace(auth, db, id, data, lines, totals);
    await this.log(auth, 'document.updated', id, { kind: 'INVOICE' });
  }

  private async invoiceDraft(auth: TenantAuth, db: TenantDb, input: InvoiceInput) {
    if (input.customerId && !(await db.customer.findFirst({ where: { id: input.customerId }, select: { id: true } }))) {
      throw missingRef('customerId', 'customer.notFound');
    }
    if (input.projectId && !(await db.project.findFirst({ where: { id: input.projectId, customerId: input.customerId! }, select: { id: true } }))) {
      throw missingRef('projectId', 'project.notFound');
    }
    if (input.purchaseOrderId && !(await db.purchaseOrder.findFirst({ where: { id: input.purchaseOrderId, projectId: input.projectId! }, select: { id: true } }))) {
      throw missingRef('purchaseOrderId', 'purchaseOrder.notFound');
    }
    const supplyDate = toDate(input.supplyDate);
    const totals = totalsOf(input.lines, await rateOn(db, supplyDate), input.discount);
    const data = {
      profile: input.profile,
      customerId: input.customerId ?? null,
      projectId: input.projectId ?? null,
      purchaseOrderId: input.purchaseOrderId ?? null,
      supplyDate,
      dueDate: toDate(input.dueDate),
      paymentMethod: input.paymentMethod,
      ...totalsData(totals),
    };
    return { data, lines: input.lines, totals };
  }

  // ── Credit and debit notes ────────────────────────────────────────────────

  async createNote(auth: TenantAuth, input: NoteInput) {
    const db = this.db.tenant(auth.tenantId);
    const { data, lines, totals } = await this.noteDraft(auth, db, input);
    const doc = await db.document.create({
      data: {
        ...data,
        tenantId: auth.tenantId,
        kind: input.kind,
        createdById: auth.userId,
        lines: { create: lineRows(auth.tenantId, '', lines, totals).map(({ documentId: _, ...row }) => row) },
      },
      select: { id: true },
    });
    await this.log(auth, 'document.created', doc.id, { kind: input.kind });
    return { id: doc.id };
  }

  async updateNote(auth: TenantAuth, id: string, input: NoteInput) {
    const db = this.db.tenant(auth.tenantId);
    const current = await this.draftOf(db, auth, id, ['CREDIT', 'DEBIT']);
    if (current.kind !== input.kind) throw badRequest('validation', { kind: 'kind.fixed' });
    const { data, lines, totals } = await this.noteDraft(auth, db, input, id);
    await this.replace(auth, db, id, data, lines, totals);
    await this.log(auth, 'document.updated', id, { kind: input.kind });
  }

  /** A note copies the invoice's type, customer, dates, payment and rate (UI_PLAN §3.3). */
  private async noteDraft(auth: TenantAuth, db: TenantDb, input: NoteInput, selfId?: string) {
    const original = await db.document.findFirst({
      where: { id: input.originalId, kind: 'INVOICE', status: { in: ACCEPTED }},
    });
    if (!original) throw missingRef('originalId', 'original.notAccepted');
    const totals = totalsOf(input.lines, original.vatRate.toFixed(2), '0');
    if (input.kind === 'CREDIT') {
      const balance = await creditBalance(db, original.id, original.taxInclusive, selfId);
      if (dec(totals.taxInclusive).gt(dec(balance.available))) throw badRequest('note.exceedsAvailable');
    }
    const data = {
      profile: original.profile,
      customerId: original.customerId,
      projectId: original.projectId,
      purchaseOrderId: original.purchaseOrderId,
      originalId: original.id,
      noteType: input.kind === 'CREDIT' ? input.noteType! : null,
      reason: input.reason,
      supplyDate: original.supplyDate,
      dueDate: original.dueDate,
      paymentMethod: original.paymentMethod,
      ...totalsData(totals),
    };
    return { data, lines: input.lines, totals };
  }

  // ── Shared ────────────────────────────────────────────────────────────────

  async remove(auth: TenantAuth, id: string) {
    const db = this.db.tenant(auth.tenantId);
    const doc = await db.document.findFirst({ where: { id}, select: { status: true, kind: true, createdById: true } });
    if (!doc) throw notFound();
    if (doc.status !== 'DRAFT') throw conflict('document.notDraft');
    const allowed = auth.permissions.has('documents.delete') || (auth.permissions.has('documents.deleteOwn') && doc.createdById === auth.userId);
    if (!allowed) throw forbidden();
    const deleted = await db.document.deleteMany({ where: { id, status: 'DRAFT' } });
    if (deleted.count === 0) throw conflict('document.notDraft');
    await this.log(auth, 'document.deleted', id, { kind: doc.kind });
  }

  async preview(auth: TenantAuth, input: DocumentPreviewInput): Promise<Totals> {
    const db = this.db.tenant(auth.tenantId);
    let rate: string;
    if (input.originalId) {
      const original = await db.document.findFirst({ where: { id: input.originalId, kind: 'INVOICE'}, select: { vatRate: true } });
      if (!original) throw missingRef('originalId', 'original.notAccepted');
      rate = original.vatRate.toFixed(2);
    } else {
      rate = await rateOn(db, toDate(input.supplyDate ?? riyadhToday()));
    }
    return totalsOf(input.lines, rate, input.originalId ? '0' : input.discount);
  }

  /** A draft of one of `kinds`: 404 when not found, 409 when issued. */
  private async draftOf(db: TenantDb, auth: TenantAuth, id: string, kinds: string[]) {
    const doc = await db.document.findFirst({ where: { id, kind: { in: kinds }}, select: { status: true, kind: true } });
    if (!doc) throw notFound();
    if (doc.status !== 'DRAFT') throw conflict('document.notDraft');
    return doc;
  }

  /** Saves a draft and replaces its lines in one transaction; refuses if it was issued meanwhile. */
  private async replace(auth: TenantAuth, db: TenantDb, id: string, data: Prisma.DocumentUncheckedUpdateManyInput, lines: DocumentLineInput[], totals: Totals) {
    await db.$transaction(async (tx) => {
      const updated = await tx.document.updateMany({ where: { id, status: 'DRAFT' }, data });
      if (updated.count === 0) throw conflict('document.notDraft');
      await tx.documentLine.deleteMany({ where: { documentId: id } });
      await tx.documentLine.createMany({ data: lineRows(auth.tenantId, id, lines, totals) });
    });
  }

  private log(auth: TenantAuth, action: string, id: string, meta: Prisma.InputJsonObject) {
    return this.audit.log({ tenantId: auth.tenantId, actorId: auth.userId, action, entityType: 'Document', entityId: id, meta, ip: auth.ip });
  }
}

/**
 * How much of an invoice credit notes may still take: its total, plus debit notes, minus credit
 * notes — issued or accepted ones (UI_PLAN §3.3: one balance for every kind of credit note).
 */
export async function creditBalance(db: Pick<TenantDb, 'document'>, invoiceId: string, invoiceTotal: Prisma.Decimal, excludeId?: string) {
  const sum = async (kind: string) => {
    const r = await db.document.aggregate({
      where: { originalId: invoiceId, kind, status: { in: LIVE }, ...(excludeId ? { id: { not: excludeId } } : {}) },
      _sum: { taxInclusive: true },
    });
    return dec((r._sum.taxInclusive ?? 0).toString());
  };
  const [credited, debited] = await Promise.all([sum('CREDIT'), sum('DEBIT')]);
  const total = dec(invoiceTotal.toString());
  return { total: total.toFixed(2), credited: credited.toFixed(2), debited: debited.toFixed(2), available: total.plus(debited).minus(credited).toFixed(2) };
}
