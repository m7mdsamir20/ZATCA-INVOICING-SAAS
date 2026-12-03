/**
 * The printed invoice / note (docs/UI_PLAN.md "شكل الطباعة", docs/mockups/invoice-print.html):
 * one A4 sheet, Arabic and English side by side, black and white except the company's own logo.
 *
 * Pure and synchronous: data in, HTML out. Every value from the database goes through `esc`, the
 * page has no scripts and loads nothing (fonts, logo and QR are inlined), and Chromium renders it
 * with JavaScript and the network turned off (pdf.service.ts).
 */

export interface PrintAddress {
  street: string | null;
  streetEn: string | null;
  district: string | null;
  city: string | null;
  cityEn: string | null;
  buildingNumber: string | null;
  postalCode: string | null;
}

export interface PrintParty {
  nameAr: string;
  nameEn: string | null;
  vatNumber: string | null;
  crNumber: string | null;
  address: PrintAddress;
}

export interface PrintLine {
  description: string;
  quantity: string;
  unitPrice: string;
  net: string;
  vat: string;
  total: string;
}

export interface PrintData {
  kind: 'INVOICE' | 'CREDIT' | 'DEBIT';
  profile: 'STANDARD' | 'SIMPLIFIED';
  number: string;
  issueDate: string;
  issueTime: string;
  supplyDate: string;
  dueDate: string;
  paymentMethod: string;
  project: string | null;
  purchaseOrder: string | null;
  original: { number: string | null; issueDate: string | null } | null;
  noteType: string | null;
  reason: string | null;
  seller: PrintParty;
  buyer: PrintParty | null;
  lines: PrintLine[];
  vatRate: string;
  lineExtension: string;
  discount: string;
  taxExclusive: string;
  taxTotal: string;
  taxInclusive: string;
  bank: { bankName: string; accountName: string; iban: string; accountNumber: string | null } | null;
  /** data: URI of the company logo (PNG/JPEG checked at upload), or null. */
  logo: string | null;
  /** The QR as an SVG document produced by the `qrcode` library from the base64 TLV. */
  qrSvg: string;
  /** @font-face rules with the font files inlined. */
  fontCss: string;
}

const TITLES: Record<string, [string, string]> = {
  'INVOICE:STANDARD': ['فاتورة ضريبية', 'Tax Invoice'],
  'INVOICE:SIMPLIFIED': ['فاتورة ضريبية مبسطة', 'Simplified Tax Invoice'],
  'CREDIT:STANDARD': ['إشعار دائن', 'Credit Note'],
  'CREDIT:SIMPLIFIED': ['إشعار دائن مبسط', 'Simplified Credit Note'],
  'DEBIT:STANDARD': ['إشعار مدين', 'Debit Note'],
  'DEBIT:SIMPLIFIED': ['إشعار مدين مبسط', 'Simplified Debit Note'],
};

export const PAYMENT: Record<string, [string, string]> = {
  CASH: ['نقدي', 'Cash'],
  CREDIT: ['آجل', 'On credit'],
  BANK_TRANSFER: ['تحويل بنكي', 'Bank transfer'],
  CARD: ['بطاقة', 'Card'],
  OTHER: ['غير محدد', 'Not specified'],
};

const NOTE_TYPES: Record<string, [string, string]> = {
  RETURN: ['مرتجع', 'Return'],
  DISCOUNT: ['خصم', 'Discount'],
  PRICE: ['تصحيح سعر', 'Price correction'],
  CANCEL: ['إلغاء الفاتورة', 'Invoice cancellation'],
};

/** HTML-escapes text for element content and quoted attributes. */
export function esc(value: string | null | undefined): string {
  return (value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** "1234567.5" → "1,234,567.50" (money is already rounded to 2 places by the API). */
export function money(value: string): string {
  const negative = value.startsWith('-');
  const [int = '0', frac = ''] = value.replace('-', '').split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${negative ? '-' : ''}${grouped}.${(frac + '00').slice(0, 2)}`;
}

/** Quantity / unit price: as entered, without the database's trailing zeros ("2.000000" → "2"). */
export function amount(value: string, minDecimals = 0): string {
  const [int = '0', frac = ''] = value.split('.');
  const trimmed = frac.replace(/0+$/, '').padEnd(minDecimals, '0');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return trimmed ? `${grouped}.${trimmed}` : grouped;
}

/** "15.00" → "15", "12.50" → "12.5". */
const rate = (value: string) => amount(value);

export const num = (value: string | null | undefined) => (value ? `<span class="num">${esc(value)}</span>` : '—');

function addressAr(a: PrintAddress): string {
  const parts = [a.buildingNumber ? `مبنى ${num(a.buildingNumber)}` : '', esc(a.street), esc(a.district), [esc(a.city), a.postalCode ? num(a.postalCode) : ''].filter(Boolean).join(' ')];
  return parts.filter(Boolean).join('، ') || '—';
}

/** The English block uses the English street and city when the company entered them. */
function addressEn(a: PrintAddress): string {
  if (!a.streetEn && !a.cityEn) return addressAr(a);
  const parts = [[a.buildingNumber ? num(a.buildingNumber) : '', esc(a.streetEn ?? a.street)].filter(Boolean).join(' '), esc(a.cityEn ?? a.city) + (a.postalCode ? ` ${num(a.postalCode)}` : '')];
  return parts.filter(Boolean).join(', ');
}

/** One label row: Arabic label | value | English label. `value` is already-escaped HTML. */
export const row = (ar: string, value: string, en: string, extra = '') =>
  `<div class="row${extra}"><span class="ar-l">${ar}</span><span class="v">${value}</span><span class="en-l">${en}</span></div>`;

/** A totals row: Arabic label | English label | amount (the amount column lines up at the end). */
const totalRow = (ar: string, en: string, value: string, extra = '') =>
  `<div class="row${extra}"><span class="ar-l">${ar}</span><span class="en-l">${en}</span><span class="v">${value}</span></div>`;

/** Arabic name with the English one under it (when there is one). */
export const bilingual = (ar: string, en: string | null | undefined) => (en && en !== ar ? `${esc(ar)} <small dir="ltr">${esc(en)}</small>` : esc(ar));

function party(titleAr: string, titleEn: string, p: PrintParty): string {
  return `<div class="party">
  <div class="bar"><span>${titleAr}</span><span class="en" lang="en">${titleEn}</span></div>
  <div class="rows">
    ${row('الاسم', bilingual(p.nameAr, p.nameEn), 'Name')}
    ${p.vatNumber ? row('الرقم الضريبي', num(p.vatNumber), 'VAT No.') : ''}
    ${p.crNumber ? row('السجل التجاري', num(p.crNumber), 'CR No.') : ''}
    ${row('العنوان', addressAr(p.address), 'Address')}
  </div>
</div>`;
}

/** Black and white, A4: shared by invoices, notes and receipt vouchers. */
export const BASE_CSS = `:root { --ink: #000; --muted: #555; --rule: #cfcfcf; }
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
@page { size: A4; margin: 9mm 12mm 8mm; }
body { margin: 0; color: var(--ink); background: #fff; font-family: 'IBM Plex Sans Arabic', sans-serif; font-size: 8.6pt; line-height: 1.45; }
.page { min-height: 279mm; display: flex; flex-direction: column; gap: 3.2mm; }
.num { font-variant-numeric: tabular-nums; direction: ltr; unicode-bidi: isolate; }
.en { direction: ltr; text-align: left; }
.masthead { display: grid; grid-template-columns: 1fr 30mm 1fr; align-items: center; gap: 6mm; padding-bottom: 3mm; border-bottom: 2px solid var(--ink); }
.co h2 { margin: 0 0 1mm; font-size: 12.5pt; font-weight: 700; line-height: 1.3; }
.co p { margin: 0; color: var(--muted); }
.co p b { color: var(--ink); font-weight: 500; }
.co-en { direction: ltr; text-align: left; }
.logo { display: flex; justify-content: center; }
.logo img { max-width: 28mm; max-height: 24mm; object-fit: contain; }
.bar { display: flex; justify-content: space-between; align-items: baseline; gap: 4mm; margin: 0 0 2mm; padding-bottom: 1.2mm; border-bottom: 1px solid var(--ink); font-weight: 600; font-size: 9.2pt; }
.bar .en { font-weight: 500; color: var(--muted); }
.title { display: flex; justify-content: space-between; align-items: baseline; padding: 1.6mm 0; border-bottom: 1px solid var(--ink); }
.title h1 { margin: 0; font-size: 15pt; font-weight: 700; }
.title .en { font-size: 12.5pt; font-weight: 600; }
.rows { display: grid; align-content: start; }
.row { display: grid; grid-template-columns: auto 1fr auto; gap: 3mm; align-items: baseline; padding: 0.8mm 0; border-bottom: 1px dotted var(--rule); }
.row:last-child { border-bottom: 0; }
.row .ar-l { color: var(--muted); }
.row .en-l { color: var(--muted); direction: ltr; }
.row .v { text-align: center; font-weight: 500; }
.row .v small { display: block; font-weight: 400; color: var(--muted); font-size: 8pt; }
.meta { display: grid; grid-template-columns: 1fr 1fr; column-gap: 8mm; align-items: start; }
.parties { display: grid; grid-template-columns: 1fr 1fr; gap: 6mm; }
.party { border: 1px solid var(--ink); padding: 2mm 3.5mm 1mm; }
.party .bar { border-bottom-color: var(--rule); }
table.items { width: 100%; border-collapse: collapse; }
.items thead { display: table-header-group; }
.items tr { break-inside: avoid; }
.items thead th { border-top: 1.5px solid var(--ink); border-bottom: 1.5px solid var(--ink); font-weight: 600; font-size: 8.2pt; line-height: 1.25; padding: 1.8mm 1.6mm; text-align: center; vertical-align: middle; }
.items thead th span { display: block; font-weight: 400; font-size: 7.2pt; color: var(--muted); direction: ltr; }
.items thead th.desc, .items thead th.desc span { text-align: right; }
.items td { padding: 1.3mm 1.6mm; border-bottom: 1px solid var(--rule); text-align: center; vertical-align: top; }
.items td.desc { text-align: start; white-space: pre-line; }
.items .idx { color: var(--muted); width: 7mm; }
.totals { width: 66%; margin-inline-start: auto; break-inside: avoid; }
.totals .row { grid-template-columns: 1fr auto auto; gap: 4mm; padding: 0.9mm 0; }
.totals .row .v { text-align: end; min-width: 26mm; }
.totals .row .ar-l, .totals .row .en-l { white-space: nowrap; }
.totals .row .en-l { text-align: left; }
.totals .due { margin-top: 1mm; padding: 2.2mm 3mm; border: 1.5px solid var(--ink); font-weight: 700; font-size: 9.6pt; }
.totals .due .ar-l, .totals .due .en-l { color: var(--ink); }
.totals .due .en-l { font-weight: 500; font-size: 8.4pt; }
.cur { color: var(--muted); font-weight: 400; margin-inline-start: 1mm; }
.foot { margin-top: auto; display: grid; grid-template-columns: 1fr 34mm; gap: 10mm; align-items: end; padding-top: 3mm; border-top: 1px solid var(--ink); break-inside: avoid; }
.qr svg { width: 30mm; height: 30mm; display: block; }
`;

/** Company block: Arabic on the right, logo in the middle, English on the left. */
export function masthead(s: PrintParty, logo: string | null): string {
  return `<header class="masthead">
    <div class="co">
      <h2>${esc(s.nameAr)}</h2>
      ${s.vatNumber ? `<p>الرقم الضريبي: <b class="num">${esc(s.vatNumber)}</b></p>` : ''}
      ${s.crNumber ? `<p>السجل التجاري: <b class="num">${esc(s.crNumber)}</b></p>` : ''}
      <p>${addressAr(s.address)}</p>
    </div>
    <div class="logo">${logo ? `<img src="${esc(logo)}" alt="">` : ''}</div>
    <div class="co co-en" lang="en">
      <h2>${esc(s.nameEn ?? s.nameAr)}</h2>
      ${s.vatNumber ? `<p>VAT No.: <b class="num">${esc(s.vatNumber)}</b></p>` : ''}
      ${s.crNumber ? `<p>CR No.: <b class="num">${esc(s.crNumber)}</b></p>` : ''}
      <p>${addressEn(s.address)}</p>
    </div>
  </header>`;
}

export function renderPrintHtml(d: PrintData): string {
  const [titleAr, titleEn] = TITLES[`${d.kind}:${d.profile}`] ?? TITLES['INVOICE:STANDARD']!;
  const pay = PAYMENT[d.paymentMethod] ?? PAYMENT.OTHER!;
  const note = d.noteType ? NOTE_TYPES[d.noteType] : undefined;
  const s = d.seller;
  const isNote = d.kind !== 'INVOICE';

  const metaStart = [
    row(isNote ? 'رقم الإشعار' : 'رقم الفاتورة', num(d.number), isNote ? 'Note No.' : 'Invoice No.'),
    row('تاريخ الإصدار', num(`${d.issueDate} ${d.issueTime.slice(0, 5)}`), 'Issue date'),
    row('تاريخ التوريد', num(d.supplyDate), 'Supply date'),
    row('تاريخ الاستحقاق', num(d.dueDate), 'Due date'),
  ];
  const metaEnd = [
    row('طريقة الدفع', bilingual(pay[0], pay[1]), 'Payment method'),
    ...(d.original ? [row('الفاتورة الأصلية', num(d.original.number) + (d.original.issueDate ? ` <small>${num(d.original.issueDate)}</small>` : ''), 'Original invoice')] : []),
    ...(note ? [row('نوع الإشعار', bilingual(note[0], note[1]), 'Note type')] : []),
    ...(isNote && d.reason ? [row('السبب', esc(d.reason), 'Reason')] : []),
    ...(d.project ? [row('المشروع', esc(d.project), 'Project')] : []),
    ...(d.purchaseOrder ? [row('أمر الشراء', num(d.purchaseOrder), 'PO No.')] : []),
  ];

  const lines = d.lines
    .map(
      (l, i) =>
        `<tr><td class="idx num">${i + 1}</td><td class="desc">${esc(l.description)}</td><td class="num">${esc(amount(l.quantity))}</td><td class="num">${esc(amount(l.unitPrice, 2))}</td><td class="num">${esc(money(l.net))}</td><td class="num">${esc(rate(d.vatRate))}%</td><td class="num">${esc(money(l.vat))}</td><td class="num">${esc(money(l.total))}</td></tr>`,
    )
    .join('\n');

  const bank = d.bank
    ? `<div class="bank">
      <div class="bar"><span>بيانات البنك</span><span class="en" lang="en">Bank details</span></div>
      <div class="rows">
        ${row('البنك', esc(d.bank.bankName), 'Bank')}
        ${row('اسم الحساب', esc(d.bank.accountName), 'Account name')}
        ${row('رقم الآيبان', num(d.bank.iban.replace(/(.{4})(?=.)/g, '$1 ')), 'IBAN')}
        ${d.bank.accountNumber ? row('رقم الحساب', num(d.bank.accountNumber), 'Account No.') : ''}
      </div>
    </div>`
    : '<div></div>';

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<title>${esc(d.number)}</title>
<style>
${d.fontCss}
${BASE_CSS}
</style>
</head>
<body>
<main class="page">
  ${masthead(s, d.logo)}

  <section class="title"><h1>${titleAr}</h1><span class="en" lang="en">${titleEn}</span></section>

  <section class="meta">
    <div class="rows">${metaStart.join('')}</div>
    <div class="rows">${metaEnd.join('')}</div>
  </section>

  <section class="parties">
    ${party('البائع', 'Seller', s)}
    ${d.buyer ? party('المشتري', 'Buyer', d.buyer) : ''}
  </section>

  <table class="items">
    <thead>
      <tr>
        <th>#</th>
        <th class="desc">الوصف<span>Description</span></th>
        <th>الكمية<span>Qty</span></th>
        <th>سعر الوحدة<span>Unit price</span></th>
        <th>المبلغ قبل الضريبة<span>Amount excl. VAT</span></th>
        <th>نسبة الضريبة<span>VAT rate</span></th>
        <th>مبلغ الضريبة<span>VAT amount</span></th>
        <th>الإجمالي شامل الضريبة<span>Total incl. VAT</span></th>
      </tr>
    </thead>
    <tbody>
${lines}
    </tbody>
  </table>

  <section class="totals rows">
    ${totalRow('الإجمالي قبل الخصم', 'Total before discount', num(money(d.lineExtension)))}
    ${totalRow('إجمالي الخصم', 'Total discount', num(money(d.discount)))}
    ${totalRow('الإجمالي الخاضع للضريبة', 'Total taxable amount', num(money(d.taxExclusive)))}
    ${totalRow(`إجمالي ضريبة القيمة المضافة <span class="num">${esc(rate(d.vatRate))}%</span>`, 'Total VAT', num(money(d.taxTotal)))}
    ${totalRow(isNote ? 'إجمالي الإشعار شامل الضريبة' : 'إجمالي المبلغ المستحق شامل الضريبة', isNote ? 'Note total incl. VAT' : 'Total due incl. VAT', `${num(money(d.taxInclusive))}<span class="cur">ر.س</span>`, ' due')}
  </section>

  <footer class="foot">
    ${bank}
    <div class="qr">${d.qrSvg}</div>
  </footer>
</main>
</body>
</html>`;
}
