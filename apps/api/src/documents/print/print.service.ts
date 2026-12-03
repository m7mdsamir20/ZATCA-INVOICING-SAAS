import { HttpStatus, Injectable } from '@nestjs/common';
import QRCode from 'qrcode';
import type { TenantAuth } from '../../auth/auth.types.js';
import { DatabaseService } from '../../common/database.service.js';
import { ApiError, notFound } from '../../common/errors.js';
import { isoOf } from '../documents.service.js';
import { isValidDocument } from '../statuses.js';
import { PdfRenderer } from './pdf.renderer.js';
import { renderPrintHtml, type PrintAddress, type PrintData, type PrintParty } from './template.js';

/** Per user, per minute: printing is cheap for a person and expensive for a script. */
const PER_USER_PER_MINUTE = 30;

/** What the snapshot holds (issue.service.ts snapshotOf); read defensively, it is JSON. */
interface Snapshot {
  seller?: { nameAr?: string; nameEn?: string | null; vatNumber?: string | null; crNumber?: string | null; address?: Partial<PrintAddress> };
  buyer?: { nameAr?: string; nameEn?: string | null; vatNumber?: string | null; crNumber?: string | null; address?: Partial<PrintAddress> } | null;
  bank?: PrintData['bank'];
  project?: string | null;
  purchaseOrder?: string | null;
  original?: { number: string | null; issueDate: string | null } | null;
}

/**
 * The printed copy of an issued document. Only documents the customer may legally receive: a tax
 * (standard) one once ZATCA has cleared it, a simplified one as soon as it is issued (CLAUDE.md §4).
 * Everything printed comes from the snapshot frozen at approval, so later edits to the company or the
 * customer never change an old invoice; the logo is the company's current one.
 */
@Injectable()
export class PrintService {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly db: DatabaseService,
    private readonly renderer: PdfRenderer,
  ) {}

  async pdf(auth: TenantAuth, id: string): Promise<{ number: string; pdf: Buffer }> {
    this.limit(auth.userId);
    const html = await this.html(auth, id);
    return { number: html.number, pdf: await this.renderer.render(html.html) };
  }

  async html(auth: TenantAuth, id: string): Promise<{ number: string; html: string }> {
    const db = this.db.tenant(auth.tenantId);
    const doc = await db.document.findFirst({
      where: { id },
      include: { lines: { orderBy: { position: 'asc' } } },
    });
    if (!doc || !doc.number || !doc.snapshot || !doc.qr || !doc.issueDate || !doc.issueTime || !isPrintable(doc)) throw notFound();
    const logo = await db.companyLogo.findFirst({ select: { mimeType: true, data: true } });

    const snap = doc.snapshot as Snapshot;
    if (!snap.seller?.nameAr) throw notFound();
    // A cleared document carries ZATCA's own QR; print that one (docs/ZATCA.md §2).
    const qr = (doc.clearedXml && qrOf(doc.clearedXml)) || doc.qr;
    const qrSvg = await QRCode.toString(qr, { type: 'svg', errorCorrectionLevel: 'M', margin: 0 });

    const data: PrintData = {
      kind: doc.kind as PrintData['kind'],
      profile: doc.profile as PrintData['profile'],
      number: doc.number,
      issueDate: isoOf(doc.issueDate),
      issueTime: doc.issueTime,
      supplyDate: isoOf(doc.supplyDate),
      dueDate: isoOf(doc.dueDate),
      paymentMethod: doc.paymentMethod,
      project: snap.project ?? null,
      purchaseOrder: snap.purchaseOrder ?? null,
      original: snap.original ?? null,
      noteType: doc.noteType,
      reason: doc.reason,
      seller: partyOf(snap.seller),
      buyer: snap.buyer?.nameAr ? partyOf(snap.buyer) : null,
      lines: doc.lines.map((l) => ({
        description: l.description,
        quantity: l.quantity.toString(),
        unitPrice: l.unitPrice.toString(),
        net: l.net.toFixed(2),
        vat: l.vat.toFixed(2),
        total: l.total.toFixed(2),
      })),
      vatRate: doc.vatRate.toFixed(2),
      lineExtension: doc.lineExtension.toFixed(2),
      discount: doc.discount.toFixed(2),
      taxExclusive: doc.taxExclusive.toFixed(2),
      taxTotal: doc.taxTotal.toFixed(2),
      taxInclusive: doc.taxInclusive.toFixed(2),
      bank: snap.bank ?? null,
      logo: logoUri(logo),
      qrSvg,
      fontCss: this.renderer.fonts(),
    };
    return { number: doc.number, html: renderPrintHtml(data) };
  }

  /** In memory, like the sign-in limiter: fine for one API instance (move to Redis when scaled out). */
  limit(userId: string): void {
    const now = Date.now();
    const entry = this.hits.get(userId);
    if (!entry || entry.resetAt <= now) {
      this.hits.set(userId, { count: 1, resetAt: now + 60_000 });
      if (this.hits.size > 10_000) for (const [k, e] of this.hits) if (e.resetAt <= now) this.hits.delete(k);
      return;
    }
    entry.count += 1;
    if (entry.count > PER_USER_PER_MINUTE) throw new ApiError(HttpStatus.TOO_MANY_REQUESTS, 'pdf.tooMany');
  }
}

/** Standard: only once cleared. Simplified: from issue (it is valid at once and reported later). */
export const isPrintable = isValidDocument;

/** The base64 TLV in the QR AdditionalDocumentReference of a UBL invoice, or null. */
export function qrOf(xml: string): string | null {
  const match = /<cbc:ID>QR<\/cbc:ID>\s*<cac:Attachment>\s*<cbc:EmbeddedDocumentBinaryObject[^>]*>([A-Za-z0-9+/=\s]+)<\/cbc:EmbeddedDocumentBinaryObject>/.exec(xml);
  return match ? match[1]!.replace(/\s+/g, '') : null;
}

/** The company logo as a data: URI (PNG/JPEG only, checked again here), or null. */
export function logoUri(logo: { mimeType: string; data: Uint8Array } | null): string | null {
  return logo && /^image\/(png|jpeg)$/.test(logo.mimeType) ? `data:${logo.mimeType};base64,${Buffer.from(logo.data).toString('base64')}` : null;
}

const EMPTY_ADDRESS: PrintAddress = { street: null, streetEn: null, district: null, city: null, cityEn: null, buildingNumber: null, postalCode: null };

export function partyOf(p: NonNullable<Snapshot['seller']>): PrintParty {
  return {
    nameAr: p.nameAr ?? '',
    nameEn: p.nameEn ?? null,
    vatNumber: p.vatNumber ?? null,
    crNumber: p.crNumber ?? null,
    address: { ...EMPTY_ADDRESS, ...p.address },
  };
}
