/** Dates from the API are ISO strings; we show them in the user's language, Gregorian calendar. */
export function formatDate(value: string | null | undefined, locale: string): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'Asia/Riyadh',
  }).format(new Date(value));
}

export function formatDateTime(value: string | null | undefined, locale: string): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Riyadh',
  }).format(new Date(value));
}

/** ISO date (yyyy-mm-dd) for <input type="date">. */
export const isoDate = (value: string | null | undefined) => (value ? value.slice(0, 10) : '');

/** Picks the Arabic or English variant of a bilingual record. */
export const localName = (row: { nameAr: string; nameEn: string }, locale: string) =>
  locale === 'ar' ? row.nameAr : row.nameEn;

/**
 * An amount from the API (a decimal string, never a float) with thousands separators and two
 * decimals, in Latin digits as on the printed invoice. Text only: no arithmetic happens here.
 */
export function formatMoney(value: string | null | undefined, digits = 2): string {
  if (value === null || value === undefined || value === '') return '—';
  const negative = value.startsWith('-');
  const [int = '0', frac = ''] = (negative ? value.slice(1) : value).split('.');
  const grouped = int.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const fraction = digits > 0 ? `.${frac.padEnd(digits, '0').slice(0, digits)}` : '';
  // The left-to-right mark keeps the minus sign before the digits inside Arabic text.
  return `${negative ? '\u200e-' : ''}${grouped}${fraction}`;
}

/** Whether an amount string from the API is above zero (display decisions only, no arithmetic). */
export const isPositive = (value: string) => !value.startsWith('-') && /[1-9]/.test(value);

/** A quantity or unit price as entered (up to 6 decimals), without trailing zeros. */
export function formatQuantity(value: string): string {
  const [int = '0', frac = ''] = value.split('.');
  const trimmed = frac.replace(/0+$/, '');
  return trimmed ? `${int}.${trimmed}` : int;
}

/** Today's date in Saudi Arabia (YYYY-MM-DD). */
export const riyadhToday = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh' }).format(now);
