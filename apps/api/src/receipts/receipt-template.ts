import { BASE_CSS, PAYMENT, bilingual, esc, masthead, money, num, row, type PrintParty } from '../documents/print/template.js';

/** A printed receipt voucher (docs/UI_PLAN.md §3.4): same header and black-and-white look as the invoice. */
export interface ReceiptPrintData {
  number: string;
  date: string;
  amount: string;
  paymentMethod: string;
  bankName: string | null;
  bankIban: string | null;
  description: string;
  invoice: { number: string; issueDate: string | null };
  customer: { nameAr: string; nameEn: string | null; vatNumber: string | null };
  company: PrintParty;
  logo: string | null;
  fontCss: string;
}

/** Pure: data in, HTML out, every database value escaped (rendered with JavaScript and network off). */
export function renderReceiptHtml(d: ReceiptPrintData): string {
  const pay = PAYMENT[d.paymentMethod] ?? PAYMENT.OTHER!;
  const rows = [
    row('رقم السند', num(d.number), 'Voucher No.'),
    row('التاريخ', num(d.date), 'Date'),
    row('استلمنا من', bilingual(d.customer.nameAr, d.customer.nameEn) + (d.customer.vatNumber ? ` <small>${num(d.customer.vatNumber)}</small>` : ''), 'Received from'),
    row('مبلغ وقدره', `${num(money(d.amount))} <span class="cur">ر.س</span>`, 'Amount', ' amount'),
    row('عن الفاتورة', num(d.invoice.number) + (d.invoice.issueDate ? ` <small>${num(d.invoice.issueDate)}</small>` : ''), 'For invoice'),
    row('طريقة السداد', bilingual(pay[0], pay[1]), 'Payment method'),
    ...(d.bankName ? [row('البنك', esc(d.bankName) + (d.bankIban ? ` <small>${num(d.bankIban.replace(/(.{4})(?=.)/g, '$1 '))}</small>` : ''), 'Bank')] : []),
    row('البيان', esc(d.description), 'Description'),
  ];

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<title>${esc(d.number)}</title>
<style>
${d.fontCss}
${BASE_CSS}
.page { min-height: 0; gap: 5mm; }
.voucher { border: 1px solid var(--ink); padding: 3mm 5mm; }
.voucher .row { padding: 2.2mm 0; font-size: 9.6pt; }
.voucher .row.amount { font-size: 11pt; font-weight: 700; }
.voucher .row .v { text-align: center; }
.signs { display: grid; grid-template-columns: 1fr 1fr; gap: 20mm; margin-top: 14mm; }
.signs div { border-top: 1px solid var(--ink); padding-top: 1.5mm; display: flex; justify-content: space-between; color: var(--muted); }
</style>
</head>
<body>
<main class="page">
  ${masthead(d.company, d.logo)}
  <section class="title"><h1>سند قبض</h1><span class="en" lang="en">Receipt Voucher</span></section>
  <section class="voucher rows">${rows.join('')}</section>
  <section class="signs">
    <div><span>المستلم</span><span class="en" lang="en">Received by</span></div>
    <div><span>المحاسب</span><span class="en" lang="en">Accountant</span></div>
  </section>
</main>
</body>
</html>`;
}
