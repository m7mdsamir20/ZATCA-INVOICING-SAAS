import { describe, expect, it } from 'vitest';
import { amount, round2 } from './money.js';
import { computeTotals } from './totals.js';
import type { Line } from './types.js';

const s = (quantity: Line['quantity'], unitPrice: Line['unitPrice'], extra: Partial<Line> = {}): Line => ({
  name: 'x',
  quantity,
  unitPrice,
  vatCategory: 'S',
  vatRate: 15,
  ...extra,
});

describe('rounding', () => {
  it('rounds half-up to two decimals (XML standard §10 examples)', () => {
    expect(amount('123.4949')).toBe('123.49');
    expect(amount('123.4951')).toBe('123.50');
    expect(amount('0.125')).toBe('0.13');
    expect(amount('2.675')).toBe('2.68'); // a float would give 2.67
    expect(round2('-0.005').toFixed(2)).toBe('-0.01');
  });
});

describe('computeTotals', () => {
  it('computes line and document amounts with decimals, never floats', () => {
    const t = computeTotals({ lines: [s(3, '33.335'), s('2.5', 40, { discount: 5 })] });
    // 3 × 33.335 = 100.005 → 100.01 ; 2.5 × 40 = 100 − 5 = 95
    expect(t.lines.map((l) => amount(l.net))).toEqual(['100.01', '95.00']);
    expect(t.lines.map((l) => amount(l.vat))).toEqual(['15.00', '14.25']);
    expect(t.lines.map((l) => amount(l.total))).toEqual(['115.01', '109.25']);
    expect(amount(t.lineExtension)).toBe('195.01');
    expect(amount(t.taxTotal)).toBe('29.25');
    expect(amount(t.taxInclusive)).toBe('224.26');
  });

  it('rounds VAT on the category total, not by adding rounded line VAT (BR-CO-17)', () => {
    // Each line: 0.10 × 15% = 0.015 → 0.02 ; three lines' VAT adds up to 0.06, the category gives 0.30 × 15% = 0.045 → 0.05.
    const t = computeTotals({ lines: [s(1, '0.10'), s(1, '0.10'), s(1, '0.10')] });
    expect(t.lines.map((l) => amount(l.vat))).toEqual(['0.02', '0.02', '0.02']);
    expect(amount(t.breakdown[0]!.tax)).toBe('0.05');
    expect(amount(t.taxTotal)).toBe('0.05');
  });

  it('applies document discounts to their VAT category', () => {
    const t = computeTotals({
      lines: [s(1, 100), s(1, 50, { vatCategory: 'Z', vatRate: 0, exemption: { code: 'VATEX-SA-32', reason: 'Export of goods' } })],
      discounts: [{ amount: 10, reason: 'خصم عام', vatCategory: 'S', vatRate: 15 }],
    });
    expect(t.breakdown.map((g) => [g.category, amount(g.taxable), amount(g.tax)])).toEqual([
      ['S', '90.00', '13.50'],
      ['Z', '50.00', '0.00'],
    ]);
    expect(amount(t.allowanceTotal)).toBe('10.00');
    expect(amount(t.taxExclusive)).toBe('140.00');
    expect(amount(t.payable)).toBe('153.50');
  });

  it('refuses inconsistent input', () => {
    expect(() => computeTotals({ lines: [] })).toThrow();
    expect(() => computeTotals({ lines: [s(0, 1)] })).toThrow();
    expect(() => computeTotals({ lines: [s(1, 10, { discount: 11 })] })).toThrow();
    expect(() => computeTotals({ lines: [s(1, 10, { vatCategory: 'E', vatRate: 0 })] })).toThrow(/exemption/);
    expect(() => computeTotals({ lines: [s(1, 10, { vatCategory: 'Z', vatRate: 15, exemption: { code: 'x', reason: 'y' } })] })).toThrow();
    expect(() => computeTotals({ lines: [s(1, 10)], discounts: [{ amount: 20, reason: 'r', vatCategory: 'S', vatRate: 15 }] })).toThrow();
  });
});
