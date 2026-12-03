'use client';

import { CheckCheck, Search } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { ApproveDialog } from '@/components/approve-dialog';
import { emptyLine, LinesEditor, linesBody, toDraft, TotalsPanel, usePreview, type LineDraft } from '@/components/document-lines';
import { Form, SelectField, TextField, useErrorText, useFieldError } from '@/components/form';
import { Button, Detail, LinkButton, Section, Sheet } from '@/components/ui';
import { api, ApiRequestError } from '@/lib/api.client';
import { formatDate, formatMoney, localName } from '@/lib/format';
import type { CreditNoteType, DocumentDetail, InvoiceOption } from '@/lib/types';

const NOTE_TYPES: CreditNoteType[] = ['RETURN', 'DISCOUNT', 'PRICE', 'CANCEL'];

export interface NoteValues {
  originalId: string;
  noteType: CreditNoteType | null;
  reason: string;
  lines: { description: string; quantity: string; unitPrice: string }[];
}

/**
 * A credit or debit note on an invoice accepted by ZATCA (docs/UI_PLAN.md §3.3). The invoice's
 * customer, dates, payment and VAT rate carry over; the API refuses a credit above what is left.
 */
export function NoteForm({
  kind,
  id,
  initial,
  original: preset,
  canApprove,
}: {
  kind: 'CREDIT' | 'DEBIT';
  id?: string;
  initial?: NoteValues;
  /** The invoice, when coming from its page (or editing). */
  original?: DocumentDetail | null;
  canApprove: boolean;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [original, setOriginal] = useState<DocumentDetail | null>(preset ?? null);
  const [noteType, setNoteType] = useState<CreditNoteType | ''>(initial?.noteType ?? '');
  const [reason, setReason] = useState(initial?.reason ?? '');
  const [lines, setLines] = useState<LineDraft[]>(() => (initial?.lines.length ? initial.lines.map(toDraft) : [emptyLine()]));
  const [confirming, setConfirming] = useState(false);
  const approveNext = useRef(false);
  const { totals, pending, error: previewError } = usePreview({ lines, discount: '0', originalId: original?.id ?? '' });

  async function save() {
    const body = { kind, originalId: original?.id ?? '', ...(kind === 'CREDIT' && noteType ? { noteType } : {}), reason, lines: linesBody(lines) };
    const approve = approveNext.current;
    approveNext.current = false;
    let docId = id;
    if (docId) await api('PUT', `/notes/${docId}`, body);
    else docId = (await api<{ id: string }>('POST', '/notes', body)).id;
    if (approve) {
      try {
        await api('POST', `/documents/${docId}/approve`);
      } catch (err) {
        const key = err instanceof ApiRequestError ? err.body.error : 'internal';
        router.push(`/notes/${docId}?approveError=${encodeURIComponent(key)}`);
        router.refresh();
        return;
      }
    }
    router.push(`/notes/${docId}`);
    router.refresh();
  }

  return (
    <Sheet>
      <Form
        id="note-form"
        action={save}
        submitLabel={t('documents.save')}
        footer={
          <>
            {canApprove && (
              <Button variant="secondary" onClick={() => setConfirming(true)}>
                <CheckCheck className="size-4" aria-hidden />
                {t('documents.saveApprove')}
              </Button>
            )}
            <LinkButton variant="ghost" href={id ? `/notes/${id}` : original ? `/invoices/${original.id}` : '/notes'}>
              {t('documents.cancel')}
            </LinkButton>
          </>
        }
      >
        <Section title={t('documents.original')} hint={kind === 'CREDIT' ? t('notes.creditHint') : t('notes.debitHint')}>
          <div className="col-span-full">
            {original && (preset || id) ? <OriginalSummary doc={original} kind={kind} /> : <OriginalPicker selected={original} onSelectAction={setOriginal} kind={kind} />}
          </div>
        </Section>
        <Section title={t('documents.basics')}>
          {kind === 'CREDIT' && (
            <SelectField
              name="noteType"
              label={t('documents.noteType')}
              value={noteType}
              placeholder={t('documents.noteType')}
              onValueChange={(v) => setNoteType(v as CreditNoteType)}
              options={NOTE_TYPES.map((v) => ({ value: v, label: t(`documents.noteTypes.${v}`) }))}
            />
          )}
          <TextField name="reason" label={t('documents.reason')} required wide maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} hint={t('notes.reasonHint')} />
        </Section>
        <Section title={t('documents.linesTitle')}>
          <div className="col-span-full">
            <LinesEditor lines={lines} onChangeAction={setLines} rows={totals?.rows} vatRate={totals?.doc.vatRate ?? original?.vatRate} />
          </div>
        </Section>
        <Section title={t('documents.totals.title')}>
          <div className="col-span-full">
            <TotalsPanel totals={totals?.doc} pending={pending} error={previewError} showDiscount={false} />
          </div>
        </Section>
      </Form>
      <ApproveDialog
        open={confirming}
        onOpenChangeAction={setConfirming}
        pending={false}
        onConfirmAction={() => {
          approveNext.current = true;
          setConfirming(false);
          (document.getElementById('note-form') as HTMLFormElement | null)?.requestSubmit();
        }}
      />
    </Sheet>
  );
}

function OriginalSummary({ doc, kind }: { doc: DocumentDetail; kind: 'CREDIT' | 'DEBIT' }) {
  const t = useTranslations('documents');
  const locale = useLocale();
  return (
    <dl className="grid gap-x-5 gap-y-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
      <Detail label={t('original')}>
        <bdi dir="ltr" className="num">
          {doc.number}
        </bdi>
      </Detail>
      <Detail label={t('customer')}>{doc.customer ? localName(doc.customer, locale) : t('noCustomer')}</Detail>
      <Detail label={t('issueDate')}>
        <span className="num">{formatDate(doc.issueDate, locale)}</span>
      </Detail>
      <Detail label={t('balance.total')}>
        <span className="num">{formatMoney(doc.balance?.total)}</span>
      </Detail>
      {kind === 'CREDIT' ? (
        <>
          <Detail label={t('balance.credited')}>
            <span className="num">{formatMoney(doc.balance?.credited)}</span>
          </Detail>
          <Detail label={t('balance.available')}>
            <span className="num text-ledger">{formatMoney(doc.balance?.available)}</span>
          </Detail>
        </>
      ) : (
        <Detail label={t('balance.debited')}>
          <span className="num">{formatMoney(doc.balance?.debited)}</span>
        </Detail>
      )}
    </dl>
  );
}

/** Search among the company's accepted invoices, then pick one. */
function OriginalPicker({ selected, onSelectAction, kind }: { selected: DocumentDetail | null; onSelectAction: (doc: DocumentDetail | null) => void; kind: 'CREDIT' | 'DEBIT' }) {
  const t = useTranslations('notes');
  const locale = useLocale();
  const errorText = useErrorText();
  const error = useFieldError('originalId');
  const [q, setQ] = useState('');
  const [options, setOptions] = useState<InvoiceOption[] | null>(null);

  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => {
      api<InvoiceOption[]>('GET', `/documents/options/invoices${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`).then((o) => live && setOptions(o), () => undefined);
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [q]);

  async function pick(id: string) {
    onSelectAction(await api<DocumentDetail>('GET', `/documents/${id}`));
  }

  return (
    <div className="space-y-3">
      <div className="relative max-w-xl">
        <Search className="pointer-events-none absolute inset-y-0 start-3 my-auto size-4 text-muted" aria-hidden />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t('searchOriginal')}
          aria-label={t('searchOriginal')}
          aria-invalid={error ? true : undefined}
          maxLength={100}
          className="h-9 w-full rounded-md border border-rule-strong bg-sheet pe-3 ps-9 text-sm aria-[invalid=true]:border-st-bad"
        />
      </div>
      {error && <p className="text-xs text-st-bad">{errorText(error)}</p>}
      {options && options.length === 0 && <p className="text-sm text-muted">{t('noOriginals')}</p>}
      {options && options.length > 0 && (
        <ul role="listbox" aria-label={t('pickOriginal')} className="max-h-64 divide-y divide-rule overflow-y-auto rounded-md border border-rule">
          {options.map((o) => {
            const active = selected?.id === o.id;
            return (
              <li key={o.id} role="option" aria-selected={active}>
                <button
                  type="button"
                  onClick={() => void pick(o.id)}
                  className={`flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 text-start text-sm hover:bg-paper ${active ? 'bg-ledger-tint text-ledger' : ''}`}
                >
                  <bdi dir="ltr" className="num w-36 font-medium">
                    {o.number}
                  </bdi>
                  <span className="min-w-40 flex-1">{o.customer ? localName(o.customer, locale) : '—'}</span>
                  <span className="num text-muted">{formatDate(o.issueDate, locale)}</span>
                  <span className="num w-28 text-end">{formatMoney(o.taxInclusive)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {selected && <OriginalSummary doc={selected} kind={kind} />}
    </div>
  );
}
