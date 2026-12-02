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
