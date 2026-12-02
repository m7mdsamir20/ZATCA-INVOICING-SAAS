import { amount, dec, plain } from './money.js';
import { computeTotals, type DocumentTotals } from './totals.js';
import type { Address, Buyer, InvoiceInput, Seller, VatCategory } from './types.js';

export const NS = {
  inv: 'urn:oasis:names:specification:ubl:schema:xsd:Invoice-2',
  cac: 'urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2',
  cbc: 'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2',
  ext: 'urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2',
} as const;

const TYPE_CODE = { invoice: '388', credit: '381', debit: '383' } as const;
const TYPE_NAME = { standard: '0100000', simplified: '0200000' } as const;

export function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** A tiny element tree rendered with 4-space indentation, like the SDK samples. */
type Child = Node | false | '' | null | undefined;
type Node = { name: string; attrs?: Record<string, string>; text?: string; children?: Child[] };
const el = (name: string, text?: string | Record<string, string>, attrs?: Record<string, string>): Node =>
  typeof text === 'string' ? { name, text, ...(attrs ? { attrs } : {}) } : { name, ...(text ? { attrs: text } : {}) };
const box = (name: string, ...children: Child[]): Node => ({ name, children });

function render(node: Node, depth: number): string {
  const pad = '    '.repeat(depth);
  const attrs = Object.entries(node.attrs ?? {})
    .map(([k, v]) => ` ${k}="${escapeXml(v)}"`)
    .join('');
  if (node.text !== undefined) return `${pad}<${node.name}${attrs}>${escapeXml(node.text)}</${node.name}>`;
  const kids = (node.children ?? []).filter((c): c is Node => Boolean(c));
  if (kids.length === 0) return `${pad}<${node.name}${attrs}/>`;
  return `${pad}<${node.name}${attrs}>\n${kids.map((k) => render(k, depth + 1)).join('\n')}\n${pad}</${node.name}>`;
}

const money = (name: string, value: Parameters<typeof amount>[0]) => el(name, amount(value), { currencyID: 'SAR' });
const percent = (rate: Parameters<typeof dec>[0]) => dec(rate).toFixed(2);

function address(a: Address): Node {
  return box(
    'cac:PostalAddress',
    el('cbc:StreetName', a.street),
    el('cbc:BuildingNumber', a.buildingNumber),
    a.additionalNumber ? el('cbc:PlotIdentification', a.additionalNumber) : undefined,
    el('cbc:CitySubdivisionName', a.district),
    el('cbc:CityName', a.city),
    el('cbc:PostalZone', a.postalCode),
    box('cac:Country', el('cbc:IdentificationCode', a.country)),
  );
}

function sellerParty(s: Seller): Node {
  return box(
    'cac:AccountingSupplierParty',
    box(
      'cac:Party',
      s.otherId && box('cac:PartyIdentification', el('cbc:ID', s.otherId.value, { schemeID: s.otherId.scheme })),
      address(s.address),
      box('cac:PartyTaxScheme', el('cbc:CompanyID', s.vatNumber), box('cac:TaxScheme', el('cbc:ID', 'VAT'))),
      box('cac:PartyLegalEntity', el('cbc:RegistrationName', s.name)),
    ),
  );
}

function buyerParty(b: Buyer | undefined): Node {
  if (!b) return box('cac:AccountingCustomerParty');
  return box(
    'cac:AccountingCustomerParty',
    box(
      'cac:Party',
      !b.vatNumber && b.otherId && box('cac:PartyIdentification', el('cbc:ID', b.otherId.value, { schemeID: b.otherId.scheme })),
      b.address && address(b.address),
      b.vatNumber && box('cac:PartyTaxScheme', el('cbc:CompanyID', b.vatNumber), box('cac:TaxScheme', el('cbc:ID', 'VAT'))),
      b.name && box('cac:PartyLegalEntity', el('cbc:RegistrationName', b.name)),
    ),
  );
}

function taxCategory(name: string, category: VatCategory, rate: Parameters<typeof dec>[0], exemption?: { code: string; reason: string }): Node {
  return box(
    name,
    el('cbc:ID', category, { schemeID: 'UN/ECE 5305', schemeAgencyID: '6' }),
    el('cbc:Percent', percent(rate)),
    exemption && el('cbc:TaxExemptionReasonCode', exemption.code),
    exemption && el('cbc:TaxExemptionReason', exemption.reason),
    box('cac:TaxScheme', el('cbc:ID', 'VAT', { schemeID: 'UN/ECE 5153', schemeAgencyID: '6' })),
  );
}

function validate(input: InvoiceInput): void {
  if (!/^3\d{13}3$/.test(input.seller.vatNumber)) throw new Error('Seller VAT number must be 15 digits starting and ending with 3');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.issueDate) || !/^\d{2}:\d{2}:\d{2}$/.test(input.issueTime)) throw new Error('Issue date/time format');
  if (input.kind !== 'invoice' && (!input.billingReference || !input.reason)) {
    throw new Error('Credit and debit notes need the original invoice number and a reason');
  }
  if (input.profile === 'standard') {
    if (!input.buyer?.name || !input.buyer.address) throw new Error('A standard invoice needs the buyer name and address');
    if (!input.supplyDate) throw new Error('A standard invoice needs the supply date');
  }
}

/**
 * The unsigned UBL 2.1 document. `signInvoice` adds the signature (UBLExtensions + cac:Signature) and,
 * for simplified documents, the QR. Totals come from `computeTotals`, never from the caller.
 */
export function buildInvoiceXml(input: InvoiceInput): { xml: string; totals: DocumentTotals } {
  validate(input);
  const totals = computeTotals(input);
  const doc = box(
    'Invoice',
    el('cbc:ProfileID', 'reporting:1.0'),
    el('cbc:ID', input.number),
    el('cbc:UUID', input.uuid),
    el('cbc:IssueDate', input.issueDate),
    el('cbc:IssueTime', input.issueTime),
    el('cbc:InvoiceTypeCode', TYPE_CODE[input.kind], { name: TYPE_NAME[input.profile] }),
    input.note ? el('cbc:Note', input.note, { languageID: 'ar' }) : undefined,
    el('cbc:DocumentCurrencyCode', 'SAR'),
    el('cbc:TaxCurrencyCode', 'SAR'),
    input.billingReference && box('cac:BillingReference', box('cac:InvoiceDocumentReference', el('cbc:ID', input.billingReference))),
    box('cac:AdditionalDocumentReference', el('cbc:ID', 'ICV'), el('cbc:UUID', String(input.icv))),
    box(
      'cac:AdditionalDocumentReference',
      el('cbc:ID', 'PIH'),
      box('cac:Attachment', el('cbc:EmbeddedDocumentBinaryObject', input.pih, { mimeCode: 'text/plain' })),
    ),
    sellerParty(input.seller),
    buyerParty(input.buyer),
    input.supplyDate && box('cac:Delivery', el('cbc:ActualDeliveryDate', input.supplyDate)),
    box(
      'cac:PaymentMeans',
      el('cbc:PaymentMeansCode', input.paymentMeansCode ?? '10'),
      input.kind !== 'invoice' && input.reason ? el('cbc:InstructionNote', input.reason) : undefined,
    ),
    ...(input.discounts ?? []).map((d) =>
      box(
        'cac:AllowanceCharge',
        el('cbc:ChargeIndicator', 'false'),
        el('cbc:AllowanceChargeReason', d.reason),
        money('cbc:Amount', d.amount),
        taxCategory('cac:TaxCategory', d.vatCategory, d.vatRate, d.exemption),
      ),
    ),
    box('cac:TaxTotal', money('cbc:TaxAmount', totals.taxTotal)),
    box(
      'cac:TaxTotal',
      money('cbc:TaxAmount', totals.taxTotal),
      ...totals.breakdown.map((g) =>
        box(
          'cac:TaxSubtotal',
          money('cbc:TaxableAmount', g.taxable),
          money('cbc:TaxAmount', g.tax),
          taxCategory('cac:TaxCategory', g.category, g.rate, g.exemption),
        ),
      ),
    ),
    box(
      'cac:LegalMonetaryTotal',
      money('cbc:LineExtensionAmount', totals.lineExtension),
      money('cbc:TaxExclusiveAmount', totals.taxExclusive),
      money('cbc:TaxInclusiveAmount', totals.taxInclusive),
      money('cbc:AllowanceTotalAmount', totals.allowanceTotal),
      money('cbc:PrepaidAmount', 0),
      money('cbc:PayableAmount', totals.payable),
    ),
    ...input.lines.map((line, i) => {
      const t = totals.lines[i]!;
      return box(
        'cac:InvoiceLine',
        el('cbc:ID', String(i + 1)),
        el('cbc:InvoicedQuantity', plain(line.quantity), { unitCode: line.unitCode ?? 'PCE' }),
        money('cbc:LineExtensionAmount', t.net),
        !t.discount.isZero() &&
          box(
            'cac:AllowanceCharge',
            el('cbc:ChargeIndicator', 'false'),
            el('cbc:AllowanceChargeReason', 'discount'),
            money('cbc:Amount', t.discount),
          ),
        box('cac:TaxTotal', money('cbc:TaxAmount', t.vat), money('cbc:RoundingAmount', t.total)),
        box(
          'cac:Item',
          el('cbc:Name', line.name),
          box('cac:ClassifiedTaxCategory', el('cbc:ID', line.vatCategory), el('cbc:Percent', percent(line.vatRate)), box('cac:TaxScheme', el('cbc:ID', 'VAT'))),
        ),
        box('cac:Price', el('cbc:PriceAmount', plain(line.unitPrice), { currencyID: 'SAR' })),
      );
    }),
  );
  doc.attrs = { xmlns: NS.inv, 'xmlns:cac': NS.cac, 'xmlns:cbc': NS.cbc, 'xmlns:ext': NS.ext };
  return { xml: `<?xml version="1.0" encoding="UTF-8"?>\n${render(doc, 0)}\n`, totals };
}
