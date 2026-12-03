import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { DocumentRow, DocumentStatus } from '@/lib/types';
import { formatDate, formatMoney, isPositive, localName } from '@/lib/format';
import { cx, Stamp, Table, Td, Th, type Tone } from './ui';

/** Shared pieces of the invoices and notes screens (server-safe: no client hooks). */

const TONES: Record<DocumentStatus, Tone> = { DRAFT: 'draft', ISSUED: 'pending', CLEARED: 'ok', REPORTED: 'ok', REJECTED: 'bad' };

export function DocumentStatusStamp({ status, withWarnings }: { status: DocumentStatus; withWarnings?: boolean }) {
  const t = useTranslations('documents.statuses');
  const warned = withWarnings && (status === 'CLEARED' || status === 'REPORTED');
  return <Stamp tone={warned ? 'pending' : TONES[status]}>{warned ? t('withWarnings') : t(status)}</Stamp>;
}

/** Where a document's page is: invoices and notes each have their own section. */
export const documentHref = (doc: { id: string; kind: string }) => (doc.kind === 'INVOICE' ? `/invoices/${doc.id}` : `/notes/${doc.id}`);

/** Quick status tabs above a list; each is a link that keeps the other filters. */
export function QuickTabs({ tabs }: { tabs: { key: string; label: string; count?: number; href: string; active: boolean }[] }) {
  return (
    <nav className="overflow-x-auto overflow-y-hidden border-b border-rule px-3">
      <ul className="flex gap-1">
        {tabs.map((tab) => (
          <li key={tab.key}>
            <Link
              href={tab.href}
              aria-current={tab.active ? 'page' : undefined}
              scroll={false}
              className={cx(
                '-mb-px flex items-center gap-2 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm',
                tab.active ? 'border-ledger font-semibold text-ledger' : 'border-transparent text-muted hover:text-ink',
              )}
            >
              {tab.label}
              {tab.count ? <span className="num rounded-full bg-paper px-1.5 text-xs text-muted">{tab.count}</span> : null}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** The documents table of the invoices and notes pages. */
export function DocumentTable({ items, locale, notes }: { items: DocumentRow[]; locale: string; notes?: boolean }) {
  const t = useTranslations('documents');
  return (
    <Table>
      <thead>
        <tr>
          <Th>{t('number')}</Th>
          <Th num>{t('date')}</Th>
          {notes && <Th>{t('original')}</Th>}
          <Th>{t('customer')}</Th>
          <Th>{notes ? t('noteType') : t('profile')}</Th>
          <Th num>{t('beforeVat')}</Th>
          <Th num>{t('vat')}</Th>
          <Th num>{t('total')}</Th>
          {!notes && <Th num>{t('paidDue')}</Th>}
          <Th>{t('status')}</Th>
        </tr>
      </thead>
      <tbody>
        {items.map((d) => (
          <tr key={d.id} className="hover:bg-paper/70">
            <Td>
              <Link href={documentHref(d)} className="font-medium hover:text-ledger hover:underline">
                {d.number ? (
                  <bdi dir="ltr" className="num whitespace-nowrap">
                    {d.number}
                  </bdi>
                ) : (
                  <span className="text-muted">{t('draftNumber')}</span>
                )}
              </Link>
            </Td>
            <Td num>{formatDate(d.issueDate ?? d.supplyDate, locale)}</Td>
            {notes && (
              <Td>
                {d.original ? (
                  <Link href={`/invoices/${d.original.id}`} className="hover:text-ledger hover:underline">
                    <bdi dir="ltr" className="num whitespace-nowrap">
                      {d.original.number}
                    </bdi>
                  </Link>
                ) : (
                  '—'
                )}
              </Td>
            )}
            <Td>{d.customer ? localName(d.customer, locale) : <span className="text-muted">{t('noCustomer')}</span>}</Td>
            <Td>{notes ? (d.noteType ? t(`noteTypes.${d.noteType}`) : t(`kinds.${d.kind}`)) : t(`profiles.${d.profile}`)}</Td>
            <Td num>{formatMoney(d.taxExclusive)}</Td>
            <Td num>{formatMoney(d.taxTotal)}</Td>
            <Td num className="font-medium">
              {formatMoney(d.taxInclusive)}
            </Td>
            {!notes && (
              <Td num className="whitespace-nowrap">
                {d.payment ? (
                  <>
                    <span className="text-muted">{formatMoney(d.payment.paid)}</span>
                    <span className="mx-1 text-muted" aria-hidden>
                      /
                    </span>
                    <span className={isPositive(d.payment.due) ? 'font-medium' : 'text-st-ok'}>{formatMoney(d.payment.due)}</span>
                  </>
                ) : (
                  <span className="text-muted">—</span>
                )}
              </Td>
            )}
            <Td>
              <DocumentStatusStamp status={d.status} withWarnings={d.withWarnings} />
            </Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

/** href of a list with some parameters changed (tabs); page always resets. */
export function listHref(path: string, params: Record<string, string | undefined>, changes: Record<string, string | undefined>) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...params, ...changes, page: undefined })) if (v) sp.set(k, v);
  const s = sp.toString();
  return s ? `${path}?${s}` : path;
}
