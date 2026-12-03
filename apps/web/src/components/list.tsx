'use client';

import { ChevronLeft, ChevronRight, LoaderCircle, Search, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { createContext, useContext, useEffect, useId, useRef, useState, useTransition, type ReactNode } from 'react';
import { Select, type SelectOption } from './select';

/**
 * List pages keep their state in the URL (?q=&page=&<filter>=): shareable, back-button friendly and
 * paged on the server. The toolbar has no submit button: filters apply when picked and the search
 * applies while typing (debounced), each time back on page 1. Layout rule (docs/DESIGN.md): the
 * search box first, stretched over the free width, with the filters beside it at the end.
 */

const SEARCH_DELAY_MS = 300;
const ALL = '__all';

type Apply = (changes: Record<string, string | undefined>) => void;
const ToolbarContext = createContext<Apply | null>(null);

function useApply() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const apply: Apply = (changes) => {
    const next = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    next.delete('page');
    const query = next.toString();
    startTransition(() => router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false }));
  };
  return { apply, pending };
}

export function ListToolbar({
  q,
  searchHint,
  children,
  active,
}: {
  q?: string | undefined;
  searchHint: string;
  /** Filters (see FilterSelect); they sit after the search box. */
  children?: ReactNode;
  /** Any search or filter applied: shows the "clear" link. */
  active: boolean;
}) {
  const t = useTranslations('list');
  const pathname = usePathname();
  const id = useId();
  const { apply, pending } = useApply();
  // The debounced search runs later: it must use the URL of that moment, not of the keystroke.
  const applyRef = useRef(apply);
  useEffect(() => {
    applyRef.current = apply;
  });

  const [text, setText] = useState(q ?? '');
  // The last query this box sent: a different `q` from the URL (clear link, back button) replaces the text.
  const sent = useRef(q ?? '');
  useEffect(() => {
    if ((q ?? '') !== sent.current) {
      sent.current = q ?? '';
      setText(q ?? '');
    }
  }, [q]);

  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const send = (value: string) => {
    clearTimeout(timer.current);
    const query = value.trim();
    if (query === sent.current) return;
    sent.current = query;
    applyRef.current({ q: query || undefined });
  };
  const onType = (value: string) => {
    setText(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => send(value), SEARCH_DELAY_MS);
  };

  return (
    <ToolbarContext.Provider value={apply}>
      <div role="search" className="flex flex-wrap items-end gap-3 border-b border-rule px-5 py-3">
        <div className="min-w-[14rem] flex-1">
          <label htmlFor={id} className="sr-only">
            {t('search')}
          </label>
          <div className="relative">
            {pending ? (
              <LoaderCircle className="pointer-events-none absolute inset-y-0 start-3 my-auto size-4 animate-spin text-ledger motion-reduce:animate-none" aria-hidden />
            ) : (
              <Search className="pointer-events-none absolute inset-y-0 start-3 my-auto size-4 text-muted" aria-hidden />
            )}
            <input
              id={id}
              type="search"
              value={text}
              onChange={(e) => onType(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') send(text);
              }}
              placeholder={searchHint}
              autoComplete="off"
              maxLength={100}
              className="h-9 w-full rounded-md border border-rule-strong bg-sheet pe-3 ps-9 text-sm text-ink placeholder:text-muted/70 hover:border-ledger/60 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ledger"
            />
          </div>
        </div>
        {children}
        {active && (
          <Link href={pathname} className="inline-flex h-9 items-center gap-1 rounded-md px-2 text-sm text-muted hover:text-ledger">
            <X className="size-4" aria-hidden />
            {t('clear')}
          </Link>
        )}
      </div>
    </ToolbarContext.Provider>
  );
}

/** A filter in the toolbar; picking a value applies at once. `resets` clears dependent filters. */
export function FilterSelect({
  name,
  label,
  value,
  options,
  resets = [],
}: {
  name: string;
  label: string;
  value?: string | undefined;
  options: SelectOption[];
  resets?: string[];
}) {
  const t = useTranslations('list');
  const apply = useContext(ToolbarContext);
  const id = useId();
  // An id that is not in the list (deleted, or hand-edited URL) shows as "all" rather than a blank box.
  const current = value && options.some((o) => o.value === value) ? value : ALL;
  return (
    <div className="w-44">
      <label htmlFor={id} className="mb-1 block text-xs font-medium">
        {label}
      </label>
      <Select
        // Remount when the URL changes (clear link, back button) so the shown value follows it.
        key={current}
        id={id}
        defaultValue={current}
        options={[{ value: ALL, label: t('all') }, ...options]}
        onValueChange={(v) => apply?.({ [name]: v === ALL ? undefined : v, ...Object.fromEntries(resets.map((r) => [r, undefined])) })}
      />
    </div>
  );
}

/**
 * Filters without a search box (a statement's or a report's period), with the toolbar's live
 * behaviour. "Clear" resets only its own keys, so the page's other parameters (a tab) stay.
 */
export function FilterBar({ children, keys, active }: { children: ReactNode; keys: readonly string[]; active: boolean }) {
  const t = useTranslations('list');
  const { apply, pending } = useApply();
  return (
    <ToolbarContext.Provider value={apply}>
      <div role="group" className="flex flex-wrap items-end gap-3 border-b border-rule px-5 py-3">
        {children}
        {pending && <LoaderCircle className="mb-2.5 size-4 animate-spin text-ledger motion-reduce:animate-none" aria-hidden />}
        {active && (
          <button
            type="button"
            onClick={() => apply(Object.fromEntries(keys.map((k) => [k, undefined])))}
            className="inline-flex h-9 items-center gap-1 rounded-md px-2 text-sm text-muted hover:text-ledger"
          >
            <X className="size-4" aria-hidden />
            {t('clear')}
          </button>
        )}
      </div>
    </ToolbarContext.Provider>
  );
}

/** A date filter in the toolbar (from / to); applies as soon as a full date is picked or cleared. */
export function DateFilter({ name, label, value }: { name: string; label: string; value?: string | undefined }) {
  const apply = useContext(ToolbarContext);
  const id = useId();
  return (
    <div className="w-40">
      <label htmlFor={id} className="mb-1 block text-xs font-medium">
        {label}
      </label>
      <input
        // Remount when the URL changes (clear link, back button) so the shown value follows it.
        key={value ?? ''}
        id={id}
        type="date"
        defaultValue={value ?? ''}
        onChange={(e) => {
          const v = e.target.value;
          if (v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v)) apply?.({ [name]: v || undefined });
        }}
        className="num h-9 w-full rounded-md border border-rule-strong bg-sheet px-2 text-sm text-ink hover:border-ledger/60"
      />
    </div>
  );
}

/** "1–25 of 130" with previous/next, keeping the search and filters. */
export function Pager({ page, pageSize, total, params }: { page: number; pageSize: number; total: number; params: Record<string, string | undefined> }) {
  const t = useTranslations('list');
  const pathname = usePathname();
  if (total <= pageSize && page === 1) return null;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  const href = (p: number) => {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) sp.set(k, v);
    if (p > 1) sp.set('page', String(p));
    const s = sp.toString();
    return s ? `${pathname}?${s}` : pathname;
  };
  const linkClass = 'inline-flex h-8 items-center gap-1 rounded-md border border-rule-strong px-3 text-sm hover:bg-paper';
  const off = 'inline-flex h-8 items-center gap-1 rounded-md border border-rule px-3 text-sm text-muted/60';
  return (
    <nav aria-label={t('pages')} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm">
      <span className="num text-muted">
        {t.rich('range', {
          from,
          to,
          total,
          // Keep "1–25" in reading order inside Arabic text.
          r: (chunks) => <bdi dir="ltr">{chunks}</bdi>,
        })}
      </span>
      <div className="flex gap-2">
        {page > 1 ? (
          <Link href={href(page - 1)} className={linkClass} rel="prev">
            <ChevronRight className="size-4 ltr:rotate-180" aria-hidden />
            {t('prev')}
          </Link>
        ) : (
          <span className={off} aria-disabled>
            <ChevronRight className="size-4 ltr:rotate-180" aria-hidden />
            {t('prev')}
          </span>
        )}
        {page < pages ? (
          <Link href={href(page + 1)} className={linkClass} rel="next">
            {t('next')}
            <ChevronLeft className="size-4 ltr:rotate-180" aria-hidden />
          </Link>
        ) : (
          <span className={off} aria-disabled>
            {t('next')}
            <ChevronLeft className="size-4 ltr:rotate-180" aria-hidden />
          </span>
        )}
      </div>
    </nav>
  );
}
