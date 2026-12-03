'use client';

import { Plus, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { api, ApiRequestError } from '@/lib/api.client';
import { formatMoney } from '@/lib/format';
import type { DocumentTotals } from '@/lib/types';
import { useErrorText, useFieldError } from './form';
import { cx } from './ui';

/** One editable line. `key` only keeps React rows stable while lines are added or removed. */
export interface LineDraft {
  key: string;
  description: string;
  quantity: string;
  unitPrice: string;
}

let nextKey = 0;
export const emptyLine = (): LineDraft => ({ key: `l${nextKey++}`, description: '', quantity: '1', unitPrice: '' });
export const toDraft = (l: { description: string; quantity: string; unitPrice: string }): LineDraft => ({ key: `l${nextKey++}`, ...l });

// Same rules as the API (documentLineSchema): plain decimals, never floats.
const QTY = /^\d{1,12}(\.\d{1,6})?$/;
const lineReady = (l: LineDraft) => l.description.trim() !== '' && QTY.test(l.quantity.trim()) && Number(l.quantity) > 0 && QTY.test(l.unitPrice.trim());
const MONEY = /^\d{1,12}(\.\d{1,2})?$/;

/** What the API receives for the lines (trimmed text). */
export const linesBody = (lines: LineDraft[]) => lines.map((l) => ({ description: l.description.trim(), quantity: l.quantity.trim(), unitPrice: l.unitPrice.trim() }));

/**
 * Live totals from the API (POST /documents/preview): the browser never computes money itself
 * (CLAUDE.md §4). Only complete lines are sent; `lines[i]` of the answer is mapped back to the row.
 */
export function usePreview(input: { lines: LineDraft[]; discount: string; supplyDate?: string; originalId?: string }) {
  // The answer remembers which request it answers: "calculating" = the current request has no answer yet.
  const [answer, setAnswer] = useState<{
    key: string;
    doc: DocumentTotals | null;
    rows: (DocumentTotals['lines'][number] | null)[];
    /** Why the API refused the current request (an `errors.*` key), shown under the totals. */
    error?: string;
  } | null>(null);
  const ready = input.lines.map(lineReady);
  const body = {
    lines: linesBody(input.lines.filter((_, i) => ready[i])),
    discount: MONEY.test(input.discount.trim()) ? input.discount.trim() : '0',
    ...(input.originalId ? { originalId: input.originalId } : input.supplyDate ? { supplyDate: input.supplyDate } : {}),
  };
  const key = JSON.stringify(body);
  const skip = input.originalId === '';

  useEffect(() => {
    if (skip) return;
    let live = true;
    const timer = setTimeout(() => {
      api<DocumentTotals>('POST', '/documents/preview', JSON.parse(key))
        .then((doc) => {
          if (!live) return;
          let n = 0;
          setAnswer({ key, doc, rows: ready.map((r) => (r ? (doc.lines[n++] ?? null) : null)) });
        })
        // Refused (no VAT rate on that date, a discount above the lines…): keep the last totals and say why.
        .catch((err: unknown) => {
          if (!live) return;
          const fields = err instanceof ApiRequestError ? err.body.fields : undefined;
          const error = (fields && Object.values(fields)[0]) || 'internal';
          setAnswer((prev) => ({ key, doc: prev?.doc ?? null, rows: prev?.rows ?? [], error }));
        });
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // `ready` follows from `key`; `key` is the whole request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, skip]);

  const totals = answer?.doc ? { doc: answer.doc, rows: answer.rows } : null;
  const pending = !skip && answer?.key !== key;
  return { totals, pending, error: pending ? undefined : answer?.error };
}

const cellInput =
  'block h-9 w-full rounded-md border border-rule-strong bg-sheet px-2 text-sm text-ink aria-[invalid=true]:border-st-bad focus-visible:outline-2 focus-visible:outline-ledger';

/** The lines table: typed in place, Enter on a row's last box moves on (and adds a line at the end). */
export function LinesEditor({
  lines,
  onChangeAction: onChange,
  rows,
  vatRate,
}: {
  lines: LineDraft[];
  onChangeAction: (lines: LineDraft[]) => void;
  rows: (DocumentTotals['lines'][number] | null)[] | undefined;
  vatRate: string | undefined;
}) {
  const t = useTranslations('documents');
  const table = useRef<HTMLTableSectionElement>(null);
  const focusRow = useRef<number | null>(null);

  useEffect(() => {
    if (focusRow.current === null) return;
    table.current?.querySelectorAll<HTMLInputElement>('input[data-first]')[focusRow.current]?.focus();
    focusRow.current = null;
  });

  const set = (i: number, field: keyof Omit<LineDraft, 'key'>, value: string) => onChange(lines.map((l, j) => (j === i ? { ...l, [field]: value } : l)));
  const add = () => {
    focusRow.current = lines.length;
    onChange([...lines, emptyLine()]);
  };
  const remove = (i: number) => onChange(lines.length > 1 ? lines.filter((_, j) => j !== i) : [emptyLine()]);
  const onKey = (i: number, last: boolean) => (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault(); // never submits the whole form from a line
    if (!last) {
      (e.currentTarget.closest('td')?.nextElementSibling?.querySelector('input') as HTMLInputElement | null)?.focus();
    } else if (i === lines.length - 1) {
      add();
    } else {
      focusRow.current = i + 1;
      onChange([...lines]);
    }
  };

  return (
    <div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[56rem] border-collapse text-sm">
          <thead>
            <tr className="text-xs text-muted">
              <th scope="col" className="w-10 px-2 py-2 text-center font-semibold">
                {t('line.number')}
              </th>
              <th scope="col" className="px-2 py-2 text-start font-semibold">
                {t('line.description')}
              </th>
              <th scope="col" className="w-28 px-2 py-2 text-center font-semibold">
                {t('line.quantity')}
              </th>
              <th scope="col" className="w-40 px-2 py-2 text-center font-semibold">
                {t('line.unitPrice')}
              </th>
              <th scope="col" className="w-24 px-2 py-2 text-center font-semibold">
                {t('line.vatRate')}
              </th>
              <th scope="col" className="w-28 px-2 py-2 text-center font-semibold">
                {t('line.vat')}
              </th>
              <th scope="col" className="w-36 px-2 py-2 text-center font-semibold">
                {t('line.total')}
              </th>
              <th scope="col" className="w-10">
                <span className="sr-only">{t('cancel')}</span>
              </th>
            </tr>
          </thead>
          <tbody ref={table}>
            {lines.map((l, i) => (
              <LineRow
                key={l.key}
                index={i}
                line={l}
                row={rows?.[i] ?? null}
                vatRate={vatRate}
                onSet={(field, value) => set(i, field, value)}
                onRemove={() => remove(i)}
                onKey={onKey}
              />
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" onClick={add} className="inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-sm font-medium text-ledger hover:bg-ledger-tint">
          <Plus className="size-4" aria-hidden />
          {t('line.add')}
        </button>
        <span className="text-xs text-muted">{t('linesHint')}</span>
      </div>
    </div>
  );
}

function LineRow({
  index: i,
  line: l,
  row,
  vatRate,
  onSet,
  onRemove,
  onKey,
}: {
  index: number;
  line: LineDraft;
  row: DocumentTotals['lines'][number] | null;
  vatRate: string | undefined;
  onSet: (field: keyof Omit<LineDraft, 'key'>, value: string) => void;
  onRemove: () => void;
  onKey: (i: number, last: boolean) => (e: React.KeyboardEvent<HTMLInputElement>) => void;
}) {
  const t = useTranslations('documents');
  const errorText = useErrorText();
  const errors = {
    description: useFieldError(`lines.${i}.description`),
    quantity: useFieldError(`lines.${i}.quantity`),
    unitPrice: useFieldError(`lines.${i}.unitPrice`),
  };
  const message = errors.description ?? errors.quantity ?? errors.unitPrice;
  const n = i + 1;
  return (
    <>
      <tr className="align-top">
        <td className="num px-2 py-1.5 text-center text-muted">{n}</td>
        <td className="px-1 py-1.5">
          <input
            data-first
            aria-label={`${t('line.description')} ${n}`}
            value={l.description}
            maxLength={1000}
            onChange={(e) => onSet('description', e.target.value)}
            onKeyDown={onKey(i, false)}
            aria-invalid={errors.description ? true : undefined}
            className={cellInput}
          />
        </td>
        <td className="px-1 py-1.5">
          <input
            aria-label={`${t('line.quantity')} ${n}`}
            value={l.quantity}
            inputMode="decimal"
            dir="ltr"
            onChange={(e) => onSet('quantity', e.target.value)}
            onKeyDown={onKey(i, false)}
            aria-invalid={errors.quantity ? true : undefined}
            className={cx(cellInput, 'num text-center')}
          />
        </td>
        <td className="px-1 py-1.5">
          <input
            aria-label={`${t('line.unitPrice')} ${n}`}
            value={l.unitPrice}
            inputMode="decimal"
            dir="ltr"
            placeholder="0.00"
            onChange={(e) => onSet('unitPrice', e.target.value)}
            onKeyDown={onKey(i, true)}
            aria-invalid={errors.unitPrice ? true : undefined}
            className={cx(cellInput, 'num text-center')}
          />
        </td>
        <td className="num px-2 py-2.5 text-center text-muted">{vatRate ? t('vatRateValue', { rate: formatMoney(vatRate, 0) }) : '—'}</td>
        <td className="num px-2 py-2.5 text-center">{row ? formatMoney(row.vat) : '—'}</td>
        <td className="num px-2 py-2.5 text-center font-medium">{row ? formatMoney(row.total) : '—'}</td>
        <td className="px-1 py-1.5 text-center">
          <button type="button" onClick={onRemove} aria-label={t('line.remove', { n })} className="rounded-md p-2 text-muted hover:bg-st-bad/5 hover:text-st-bad">
            <Trash2 className="size-4" aria-hidden />
          </button>
        </td>
      </tr>
      {message && (
        <tr>
          <td />
          <td colSpan={7} className="px-1 pb-1.5 text-xs text-st-bad">
            {errorText(message)}
          </td>
        </tr>
      )}
    </>
  );
}

/** The totals block, as on the printed invoice. */
export function TotalsPanel({
  totals,
  pending,
  error,
  showDiscount = true,
}: {
  totals: DocumentTotals | undefined;
  pending: boolean;
  /** An `errors.*` key: why the totals could not be computed. */
  error?: string | undefined;
  showDiscount?: boolean;
}) {
  const t = useTranslations('documents.totals');
  const errorText = useErrorText();
  const rows: [string, string | undefined][] = [
    [t('lineExtension'), totals?.lineExtension],
    ...(showDiscount ? ([[t('discount'), totals?.discount]] as [string, string | undefined][]) : []),
    [t('taxable'), totals?.taxExclusive],
    [t('vat', { rate: totals ? formatMoney(totals.vatRate, 0) : '—' }), totals?.taxTotal],
  ];
  return (
    <div className="ms-auto w-full max-w-sm" aria-busy={pending}>
      <dl className="divide-y divide-rule text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-center justify-between gap-4 py-2">
            <dt className="text-muted">{label}</dt>
            <dd className="num">{formatMoney(value)}</dd>
          </div>
        ))}
        <div className="flex items-center justify-between gap-4 py-2.5 text-base font-semibold">
          <dt>{t('due')}</dt>
          <dd className="num">{formatMoney(totals?.taxInclusive)}</dd>
        </div>
      </dl>
      <p role="status" aria-live="polite" className={cx('min-h-4 text-xs', error ? 'text-st-bad' : 'text-muted')}>
        {pending ? t('calculating') : error ? errorText(error) : ''}
      </p>
    </div>
  );
}
