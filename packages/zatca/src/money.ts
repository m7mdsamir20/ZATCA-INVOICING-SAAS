import { Decimal } from 'decimal.js';

/**
 * Our own Decimal class so a global `Decimal.set` elsewhere can never change invoice maths.
 * ZATCA rounds half-up (XML Implementation Standard §10).
 */
export const Dec = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
export type Dec = Decimal;
export type DecInput = Decimal.Value;

export const dec = (v: DecInput): Dec => new Dec(v);

/** Rounds to 2 decimals, half-up: 123.4949 → 123.49, 123.4951 → 123.50. */
export const round2 = (v: DecInput): Dec => new Dec(v).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

/** Amount as written in the XML: always 2 decimals, Latin digits, no grouping. */
export const amount = (v: DecInput): string => round2(v).toFixed(2);

/** A quantity, price or rate as written in the XML: no exponent, trailing zeros kept as given. */
export const plain = (v: DecInput): string => new Dec(v).toFixed();
