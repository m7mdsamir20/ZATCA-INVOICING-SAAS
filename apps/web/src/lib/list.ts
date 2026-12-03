/** Next.js page `searchParams`. */
export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** The list's own URL parameters (single values only; unknown keys are ignored). */
export function pickParams<K extends string>(sp: Awaited<SearchParams>, keys: readonly K[]): Record<K, string | undefined> {
  const out = {} as Record<K, string | undefined>;
  for (const key of keys) {
    const v = sp[key];
    const value = Array.isArray(v) ? v[0] : v;
    out[key] = value && value.length <= 100 ? value : undefined;
  }
  return out;
}

/** `?a=1&b=2` from the defined values, for the API call. */
export function toQuery(params: Record<string, string | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) sp.set(k, v);
  const s = sp.toString();
  return s ? `?${s}` : '';
}
