import type { Prisma, TenantDb } from '@zatca/db';
import { dec } from '@zatca/zatca';
import { LIVE } from '../documents/statuses.js';

type Db = Pick<TenantDb, 'document' | 'receipt'>;

/**
 * Documents the customer owes: valid ones the customer may hold. A tax (standard) invoice or debit
 * note once ZATCA has cleared it, a simplified one from issue (it is valid at once, reported later).
 */
export const VALID: Prisma.DocumentWhereInput = {
  OR: [
    { profile: 'STANDARD', status: 'CLEARED' },
    { profile: 'SIMPLIFIED', status: { in: ['ISSUED', 'REPORTED'] } },
  ],
};

/**
 * What adjusts an invoice: valid debit notes add to it, credit notes take from it as soon as they
 * are issued (the same rule that guards the credit balance, documents.service.ts creditBalance).
 */
const ADJUSTING: Prisma.DocumentWhereInput = {
  OR: [
    { kind: 'DEBIT', AND: [VALID] },
    { kind: 'CREDIT', status: { in: LIVE } },
  ],
};

export interface InvoiceDue {
  /** Invoice + debit notes − credit notes. */
  total: string;
  paid: string;
  /** total − paid; below zero when a credit note came after the payment. */
  due: string;
}

/**
 * Paid and remaining for each invoice (docs/UI_PLAN.md §3.4): two grouped queries for any number of
 * invoices. Call it inside the transaction that holds the invoice row when the answer guards a write.
 */
export async function invoiceDues(db: Db, invoices: { id: string; taxInclusive: Prisma.Decimal }[]): Promise<Map<string, InvoiceDue>> {
  const result = new Map<string, InvoiceDue>();
  if (invoices.length === 0) return result;
  const ids = invoices.map((i) => i.id);
  const [notes, receipts] = await Promise.all([
    db.document.groupBy({ by: ['originalId', 'kind'], where: { originalId: { in: ids }, AND: [ADJUSTING] }, _sum: { taxInclusive: true } }),
    db.receipt.groupBy({ by: ['invoiceId'], where: { invoiceId: { in: ids } }, _sum: { amount: true } }),
  ]);
  for (const invoice of invoices) {
    const noteSum = (kind: string) => dec((notes.find((n) => n.originalId === invoice.id && n.kind === kind)?._sum.taxInclusive ?? 0).toString());
    const total = dec(invoice.taxInclusive.toString()).plus(noteSum('DEBIT')).minus(noteSum('CREDIT'));
    const paid = dec((receipts.find((r) => r.invoiceId === invoice.id)?._sum.amount ?? 0).toString());
    result.set(invoice.id, { total: total.toFixed(2), paid: paid.toFixed(2), due: total.minus(paid).toFixed(2) });
  }
  return result;
}

/**
 * Balance due from each customer (docs/UI_PLAN.md §3.5): valid invoices + valid debit notes −
 * credit notes − receipts.
 */
export async function customerBalances(db: Db, customerIds: string[]): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  if (customerIds.length === 0) return result;
  const [docs, receipts] = await Promise.all([
    db.document.groupBy({
      by: ['customerId', 'kind'],
      where: { customerId: { in: customerIds }, OR: [{ kind: 'INVOICE', AND: [VALID] }, ADJUSTING] },
      _sum: { taxInclusive: true },
    }),
    db.receipt.groupBy({ by: ['customerId'], where: { customerId: { in: customerIds } }, _sum: { amount: true } }),
  ]);
  for (const id of customerIds) {
    const sum = (kind: string) => dec((docs.find((d) => d.customerId === id && d.kind === kind)?._sum.taxInclusive ?? 0).toString());
    const paid = dec((receipts.find((r) => r.customerId === id)?._sum.amount ?? 0).toString());
    result.set(id, sum('INVOICE').plus(sum('DEBIT')).minus(sum('CREDIT')).minus(paid).toFixed(2));
  }
  return result;
}

export interface StatementEntry {
  date: string;
  type: 'INVOICE' | 'DEBIT' | 'CREDIT' | 'RECEIPT';
  id: string;
  number: string;
  /** The invoice a note or a receipt belongs to. */
  invoice: { id: string; number: string | null } | null;
  /** Owed by the customer (invoices, debit notes). */
  debit: string;
  /** Taken off (credit notes, receipts). */
  credit: string;
  balance: string;
}

const day = (d: Date) => d.toISOString().slice(0, 10);

/**
 * A customer's account (docs/UI_PLAN.md §3.5 "كشف حساب"): what the balance is made of, in date order,
 * with a running balance. Entries before `from` are carried in as the opening balance.
 */
export async function customerStatement(db: Db, customerId: string, from?: string, to?: string) {
  const [docs, receipts] = await Promise.all([
    db.document.findMany({
      where: { customerId, OR: [{ kind: 'INVOICE', AND: [VALID] }, ADJUSTING] },
      select: { id: true, kind: true, number: true, issueDate: true, issuedAt: true, taxInclusive: true, original: { select: { id: true, number: true } } },
    }),
    db.receipt.findMany({
      where: { customerId },
      select: { id: true, number: true, date: true, createdAt: true, amount: true, invoice: { select: { id: true, number: true } } },
    }),
  ]);
  const all = [
    ...docs.map((d) => ({
      date: day(d.issueDate!),
      at: d.issuedAt?.getTime() ?? 0,
      type: d.kind as StatementEntry['type'],
      id: d.id,
      number: d.number ?? '',
      invoice: d.original,
      debit: d.kind === 'CREDIT' ? dec(0) : dec(d.taxInclusive.toString()),
      credit: d.kind === 'CREDIT' ? dec(d.taxInclusive.toString()) : dec(0),
    })),
    ...receipts.map((r) => ({
      date: day(r.date),
      at: r.createdAt.getTime(),
      type: 'RECEIPT' as const,
      id: r.id,
      number: r.number,
      invoice: r.invoice,
      debit: dec(0),
      credit: dec(r.amount.toString()),
    })),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.at - b.at);

  let running = dec(0);
  let opening = dec(0);
  let debit = dec(0);
  let credit = dec(0);
  const entries: StatementEntry[] = [];
  for (const e of all) {
    if (to && e.date > to) break;
    running = running.plus(e.debit).minus(e.credit);
    if (from && e.date < from) {
      opening = running;
      continue;
    }
    debit = debit.plus(e.debit);
    credit = credit.plus(e.credit);
    entries.push({ date: e.date, type: e.type, id: e.id, number: e.number, invoice: e.invoice, debit: e.debit.toFixed(2), credit: e.credit.toFixed(2), balance: running.toFixed(2) });
  }
  return { opening: opening.toFixed(2), debit: debit.toFixed(2), credit: credit.toFixed(2), closing: running.toFixed(2), entries };
}
