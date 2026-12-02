import { dec, round2, type Dec } from './money.js';
import type { InvoiceInput, VatCategory } from './types.js';

export interface LineTotals {
  /** BT-131: round2(price × quantity) − discount. */
  net: Dec;
  discount: Dec;
  /** KSA-11: round2(net × rate / 100). */
  vat: Dec;
  /** KSA-12: net + vat (BR-KSA-51). */
  total: Dec;
}

export interface VatBreakdown {
  category: VatCategory;
  rate: Dec;
  exemption?: { code: string; reason: string };
  /** BT-116. */
  taxable: Dec;
  /** BT-117: rounded on the category total, not summed from rounded lines (XML standard §10, BR-CO-17). */
  tax: Dec;
}

export interface DocumentTotals {
  lines: LineTotals[];
  breakdown: VatBreakdown[];
  /** BT-106 */
  lineExtension: Dec;
  /** BT-107 */
  allowanceTotal: Dec;
  /** BT-109 */
  taxExclusive: Dec;
  /** BT-110 */
  taxTotal: Dec;
  /** BT-112 */
  taxInclusive: Dec;
  /** BT-115 */
  payable: Dec;
}

const keyOf = (category: VatCategory, rate: Dec, exemptionCode?: string) => `${category}|${rate.toFixed()}|${exemptionCode ?? ''}`;

/**
 * Totals exactly as ZATCA computes them. Rounding is half-up to 2 decimals, done on each part
 * separately (XML Implementation Standard §7–10). Every amount is a Decimal: never a float.
 */
export function computeTotals(input: Pick<InvoiceInput, 'lines' | 'discounts'>): DocumentTotals {
  if (input.lines.length === 0) throw new Error('A document needs at least one line');
  const groups = new Map<string, VatBreakdown>();
  const group = (category: VatCategory, rate: Dec, exemption?: { code: string; reason: string }) => {
    if (category !== 'S' && !rate.isZero()) throw new Error(`VAT category ${category} must have a 0% rate`);
    if (category === 'S' && !rate.gt(0)) throw new Error('VAT category S needs a positive rate');
    if (category !== 'S' && !exemption) throw new Error(`VAT category ${category} needs an exemption reason`);
    const key = keyOf(category, rate, exemption?.code);
    let g = groups.get(key);
    if (!g) {
      g = { category, rate, taxable: dec(0), tax: dec(0), ...(category === 'S' ? {} : { exemption }) };
      groups.set(key, g);
    }
    return g;
  };

  const lines = input.lines.map((line) => {
    const quantity = dec(line.quantity);
    const price = dec(line.unitPrice);
    if (quantity.lte(0)) throw new Error('Line quantity must be positive');
    if (price.lt(0)) throw new Error('Line price cannot be negative');
    const discount = round2(line.discount ?? 0);
    const net = round2(price.times(quantity)).minus(discount);
    if (net.lt(0)) throw new Error('Line discount is larger than the line amount');
    const rate = dec(line.vatRate);
    const vat = round2(net.times(rate).dividedBy(100));
    const g = group(line.vatCategory, rate, line.exemption);
    g.taxable = g.taxable.plus(net);
    return { net, discount, vat, total: net.plus(vat) };
  });

  let allowanceTotal = dec(0);
  for (const d of input.discounts ?? []) {
    const value = round2(d.amount);
    if (value.lte(0)) throw new Error('A document discount must be positive');
    const g = group(d.vatCategory, dec(d.vatRate), d.exemption);
    g.taxable = g.taxable.minus(value);
    if (g.taxable.lt(0)) throw new Error('A document discount is larger than its VAT category');
    allowanceTotal = allowanceTotal.plus(value);
  }

  const breakdown = [...groups.values()];
  for (const g of breakdown) g.tax = round2(g.taxable.times(g.rate).dividedBy(100));

  const lineExtension = lines.reduce((s, l) => s.plus(l.net), dec(0));
  const taxExclusive = lineExtension.minus(allowanceTotal);
  const taxTotal = breakdown.reduce((s, g) => s.plus(g.tax), dec(0));
  const taxInclusive = taxExclusive.plus(taxTotal);
  return { lines, breakdown, lineExtension, allowanceTotal, taxExclusive, taxTotal, taxInclusive, payable: taxInclusive };
}
