import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Prisma, TenantDb } from '@zatca/db';
import { buildInvoiceXml, dec, ksaDateTime, signInvoice, type InvoiceInput } from '@zatca/zatca';
import type { TenantAuth } from '../auth/auth.types.js';
import { AuditService } from '../common/audit.service.js';
import { DatabaseService } from '../common/database.service.js';
import { badRequest, conflict, notFound } from '../common/errors.js';
import { SecretBox } from '../common/secret-box.js';
import { CONFIG, type AppConfig } from '../config.js';
import { buyerOf, sellerOf } from '../zatca/parties.js';
import { UnitVault } from '../zatca/unit-vault.js';
import { ACCEPTED, creditBalance, isoOf, rateOn, toDate, totalsOf } from './documents.service.js';
import { SubmissionService } from './submission.service.js';

/** UNCL4461 payment means (BT-81). */
const PAYMENT_MEANS: Record<string, string> = { CASH: '10', CREDIT: '30', BANK_TRANSFER: '42', CARD: '48', OTHER: '1' };
/** Profiles each EGS unit type may issue (CSR "title": 1100 both, 1000 standard, 0100 simplified). */
const UNIT_PROFILES: Record<string, string[]> = { '1100': ['STANDARD', 'SIMPLIFIED'], '1000': ['STANDARD'], '0100': ['SIMPLIFIED'] };
const SERIES_MARK: Record<string, string> = { INVOICE: '', CREDIT: 'CN-', DEBIT: 'DN-', RECEIPT: 'RV-' };

/**
 * Approval = issuing (CLAUDE.md §4): number, ICV/PIH, XML, hash and signature in one transaction
 * that holds the company's EGS unit row, so the chain can never fork; then the document goes to
 * ZATCA at once (clearance is awaited, reporting runs in the background, both retried by the
 * outbox). Nothing is consumed — number or ICV — unless the whole transaction commits.
 */
@Injectable()
export class IssueService {
  constructor(
    @Inject(CONFIG) private readonly config: AppConfig,
    private readonly db: DatabaseService,
    private readonly box: SecretBox,
    private readonly audit: AuditService,
    private readonly submission: SubmissionService,
  ) {}

  async approve(auth: TenantAuth, id: string) {
    const tenantId = auth.tenantId;
    const db = this.db.tenant(tenantId);
    const doc = await db.document.findFirst({
      where: { id },
      include: { lines: { orderBy: { position: 'asc' } }, customer: true, project: true, purchaseOrder: true, original: true },
    });
    if (!doc) throw notFound();
    if (doc.status !== 'DRAFT') throw conflict('document.notDraft');

    const company = await db.tenant.findFirst({ where: { id: tenantId } });
    if (!company) throw notFound();
    if (!company.invoicePrefix) throw badRequest('invoice.prefixMissing');
    const unit = await db.egsUnit.findFirst({ where: { env: this.config.ZATCA_ENV } });
    if (!unit || unit.step !== 'ACTIVE' || !unit.productionTokenEnc || !unit.productionSecretEnc) throw badRequest('zatca.notLinked');
    if (!UNIT_PROFILES[unit.invoiceType]?.includes(doc.profile)) throw badRequest('zatca.profileNotAllowed');
    if (doc.kind !== 'INVOICE' && (!doc.original || !ACCEPTED.includes(doc.original.status))) throw badRequest('validation', { originalId: 'original.notAccepted' });

    const standard = doc.profile === 'STANDARD';
    const seller = sellerOf(company);
    const buyer = buyerOf(doc.customer, standard);
    const bank = await db.bankAccount.findFirst({ select: { bankName: true, accountName: true, iban: true, accountNumber: true } });

    // An invoice takes the rate in effect on its supply date now (a rate may have been added since
    // the draft was saved); a note keeps its invoice's rate.
    const rate = doc.kind === 'INVOICE' ? await rateOn(db, doc.supplyDate) : doc.original!.vatRate.toFixed(2);
    const lines = doc.lines.map((l) => ({ description: l.description, quantity: l.quantity.toString(), unitPrice: l.unitPrice.toString() }));
    const totals = totalsOf(lines, rate, doc.discount.toFixed(2));

    const vault = UnitVault.open(this.box, UnitVault.context(unit), unit.dekEnc);
    const privateKey = vault.open('privateKey', unit.privateKeyEnc);
    const certificate = vault.open('productionToken', unit.productionTokenEnc);

    const issued = await db.$transaction(
      async (tx) => {
        // 1. The EGS unit row: one issuer at a time, so ICV and PIH form one chain.
        const [locked] = await tx.$queryRaw<{ icv: bigint; pih: string }[]>`SELECT icv, pih FROM EgsUnit WHERE id = ${unit.id} AND tenantId = ${tenantId} FOR UPDATE`;
        if (!locked) throw notFound();
        // 2. The document itself: still a draft, and still the draft read above? Everything signed
        // below (lines, totals, parties) comes from that read; a save in between (which replaces the
        // lines) must not slip under the signature, so the approver is asked to look again.
        const [current] = await tx.$queryRaw<{ status: string }[]>`SELECT status FROM Document WHERE id = ${id} AND tenantId = ${tenantId} FOR UPDATE`;
        if (current?.status !== 'DRAFT') throw conflict('document.notDraft');
        const latest = await tx.document.findFirst({ where: { id }, select: { updatedAt: true } });
        if (latest?.updatedAt.getTime() !== doc.updatedAt.getTime()) throw conflict('document.changed');
        // 3. A credit note may not take more than what is left of its invoice.
        if (doc.kind === 'CREDIT') {
          await tx.$queryRaw`SELECT id FROM Document WHERE id = ${doc.originalId} AND tenantId = ${tenantId} FOR UPDATE`;
          const balance = await creditBalance(tx, doc.originalId!, doc.original!.taxInclusive);
          if (dec(totals.taxInclusive).gt(dec(balance.available))) throw badRequest('note.exceedsAvailable');
        }
        // 4. The visible number, from the company's series of this kind.
        const number = await nextNumber(tx, tenantId, doc.kind, company.invoicePrefix!, company.invoiceNumberStart);

        const now = new Date();
        const ksa = ksaDateTime(now);
        const uuid = randomUUID();
        const icv = locked.icv + 1n;
        const input: InvoiceInput = {
          kind: doc.kind.toLowerCase() as InvoiceInput['kind'],
          profile: doc.profile.toLowerCase() as InvoiceInput['profile'],
          number,
          uuid,
          issueDate: ksa.slice(0, 10),
          issueTime: ksa.slice(11, 19),
          supplyDate: isoOf(doc.supplyDate),
          icv,
          pih: locked.pih,
          paymentMeansCode: PAYMENT_MEANS[doc.paymentMethod] ?? '1',
          ...(doc.original ? { billingReference: doc.original.number!, reason: doc.reason ?? '' } : {}),
          seller,
          ...(buyer ? { buyer } : {}),
          lines: lines.map((l) => ({ name: l.description, quantity: l.quantity, unitPrice: l.unitPrice, vatCategory: 'S' as const, vatRate: rate })),
          discounts: dec(totals.discount).gt(0) ? [{ amount: totals.discount, reason: 'Discount', vatCategory: 'S' as const, vatRate: rate }] : [],
        };
        const signed = signInvoice(buildInvoiceXml(input).xml, { privateKey, certificate, signingTime: now });

        // Lines first: the database refuses line changes once the document is not a draft.
        for (const [i, l] of doc.lines.entries()) {
          const line = await tx.documentLine.updateMany({ where: { id: l.id, documentId: id }, data: totals.lines[i]! });
          if (line.count !== 1) throw conflict('document.changed');
        }
        if ((await tx.documentLine.count({ where: { documentId: id } })) !== doc.lines.length) throw conflict('document.changed');
        await tx.document.updateMany({
          where: { id, status: 'DRAFT' },
          data: {
            status: 'ISSUED',
            number,
            uuid,
            icv,
            pih: locked.pih,
            invoiceHash: signed.invoiceHash,
            qr: signed.qr,
            signedXml: signed.xml,
            issuedAt: now,
            issueDate: toDate(input.issueDate),
            issueTime: input.issueTime,
            egsUnitId: unit.id,
            approvedById: auth.userId,
            vatRate: rate,
            discount: totals.discount,
            lineExtension: totals.lineExtension,
            taxExclusive: totals.taxExclusive,
            taxTotal: totals.taxTotal,
            taxInclusive: totals.taxInclusive,
            nextAttemptAt: now,
            snapshot: snapshotOf(company, doc, bank) as Prisma.InputJsonValue,
          },
        });
        await tx.egsUnit.updateMany({ where: { id: unit.id }, data: { icv, pih: signed.invoiceHash } });
        return { number, icv };
      },
      { timeout: 20_000 },
    );

    await this.audit.log({
      tenantId,
      actorId: auth.userId,
      action: 'document.approved',
      entityType: 'Document',
      entityId: id,
      meta: { kind: doc.kind, profile: doc.profile, number: issued.number, icv: issued.icv.toString() },
      ip: auth.ip,
    });

    // A tax invoice is not approved until ZATCA clears it: wait for the answer. A simplified one
    // is valid at once and is reported in the background (within 24 hours).
    if (standard) await this.submission.submit(tenantId, id);
    else this.submission.background(tenantId, id);

    const after = await db.document.findFirstOrThrow({ where: { id }, select: { id: true, number: true, status: true } });
    return after;
  }
}

/** Next visible number of the company's series of this kind (receipts too); invoices continue from its start number. */
export async function nextNumber(tx: Pick<TenantDb, 'numberSeries' | '$queryRaw'>, tenantId: string, kind: string, prefix: string, start: number) {
  await tx.numberSeries.upsert({
    where: { tenantId_kind: { tenantId, kind } },
    create: { tenantId, kind },
    update: {},
  });
  const [row] = await tx.$queryRaw<{ id: string; last: number }[]>`SELECT id, last FROM NumberSeries WHERE tenantId = ${tenantId} AND kind = ${kind} FOR UPDATE`;
  const next = Math.max(Number(row!.last) + 1, kind === 'INVOICE' ? start : 1);
  await tx.numberSeries.updateMany({ where: { id: row!.id }, data: { last: next } });
  return `${prefix}-${SERIES_MARK[kind]}${String(next).padStart(6, '0')}`;
}

type Company = NonNullable<Awaited<ReturnType<TenantDb['tenant']['findFirst']>>>;
type Customer = NonNullable<Awaited<ReturnType<TenantDb['customer']['findFirst']>>>;

/** What the printed document shows, frozen at approval: later edits to the company or customer never change it. */
function snapshotOf(
  company: Company,
  doc: { customer: Customer | null; project: { name: string } | null; purchaseOrder: { number: string } | null; original: { number: string | null; issueDate: Date | null } | null },
  bank: { bankName: string; accountName: string; iban: string; accountNumber: string | null } | null,
) {
  const address = (r: { street: string | null; streetEn: string | null; district: string | null; city: string | null; cityEn: string | null; region: string | null; regionEn: string | null; buildingNumber: string | null; postalCode: string | null }) => ({
    street: r.street,
    streetEn: r.streetEn,
    district: r.district,
    city: r.city,
    cityEn: r.cityEn,
    region: r.region,
    regionEn: r.regionEn,
    buildingNumber: r.buildingNumber,
    postalCode: r.postalCode,
  });
  const c = doc.customer;
  return {
    seller: {
      nameAr: company.nameAr,
      nameEn: company.nameEn,
      vatNumber: company.vatNumber,
      crNumber: company.crNumber,
      phone: company.phone,
      email: company.email,
      website: company.website,
      address: address(company),
    },
    buyer: c
      ? { type: c.type, nameAr: c.nameAr, nameEn: c.nameEn, vatNumber: c.vatNumber, crNumber: c.crNumber, otherId: c.otherId, phone: c.phone, email: c.email, address: address(c) }
      : null,
    bank,
    project: doc.project?.name ?? null,
    purchaseOrder: doc.purchaseOrder?.number ?? null,
    original: doc.original ? { number: doc.original.number, issueDate: doc.original.issueDate ? isoOf(doc.original.issueDate) : null } : null,
  };
}
