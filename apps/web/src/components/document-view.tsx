import { Copy, FileCode2, MinusCircle, Pencil, PlusCircle, ReceiptText } from 'lucide-react';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import type { CurrentUser } from '@zatca/shared';
import type { DocumentDetail } from '@/lib/types';
import { formatDate, formatDateTime, formatMoney, formatQuantity, isPositive, localName } from '@/lib/format';
import { DraftActions, PrintActions } from './document-actions';
import { TotalsPanel } from './document-lines';
import { documentHref, DocumentStatusStamp } from './documents';
import { cx, Detail, LinkButton, PageHeader, Sheet, Table, Td, Th } from './ui';

const ACCEPTED = ['CLEARED', 'REPORTED'];

/** What the customer may receive (same rule as the API): a tax document once cleared, a simplified one once issued. */
const printable = (doc: { profile: string; status: string }) =>
  doc.profile === 'STANDARD' ? doc.status === 'CLEARED' : doc.status === 'ISSUED' || doc.status === 'REPORTED';

function Block({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <Sheet className={cx('mt-5', className)}>
      <div className="border-b border-rule px-5 py-3">
        <h2 className="text-base font-semibold">{title}</h2>
      </div>
      {children}
    </Sheet>
  );
}

/** The page of one invoice or note (docs/UI_PLAN.md §3.2–3.3): data, ZATCA's answer, history. */
export async function DocumentView({ doc, me, approveError }: { doc: DocumentDetail; me: CurrentUser; approveError?: string | undefined }) {
  const [t, locale] = await Promise.all([getTranslations(), getLocale()]);
  const can = (p: string) => me.permissions.includes(p as never);
  const isInvoice = doc.kind === 'INVOICE';
  const list = isInvoice ? { href: '/invoices', label: t('invoices.title') } : { href: '/notes', label: t('notes.title') };
  const draft = doc.status === 'DRAFT';
  const accepted = ACCEPTED.includes(doc.status);
  const title = doc.number ?? `${t(`documents.kinds.${doc.kind}`)} — ${t('documents.draftNumber')}`;
  const editHref = isInvoice ? `/invoices/${doc.id}/edit` : `/notes/${doc.id}/edit`;
  const canDelete = draft && (can('documents.delete') || (can('documents.deleteOwn') && doc.createdById === me.id));

  const actions = (
    <>
      {draft && can('documents.manage') && (
        <LinkButton href={editHref} variant="secondary">
          <Pencil className="size-4" aria-hidden />
          {t('common.edit')}
        </LinkButton>
      )}
      {draft && (canDelete || can('documents.approve')) && (
        <DraftActions id={doc.id} listHref={list.href} canApprove={can('documents.approve')} canDelete={canDelete} initialError={approveError} />
      )}
      {printable(doc) && <PrintActions href={`/api/documents/${doc.id}/pdf`} />}
      {!draft && (
        <LinkButton href={`/api/documents/${doc.id}/xml`} variant="secondary" prefetch={false}>
          <FileCode2 className="size-4" aria-hidden />
          {t('documents.xml')}
        </LinkButton>
      )}
      {isInvoice && accepted && can('documents.manage') && (
        <>
          <LinkButton href={`/notes/new?kind=CREDIT&originalId=${doc.id}`} variant="secondary">
            <MinusCircle className="size-4" aria-hidden />
            {t('documents.creditNote')}
          </LinkButton>
          <LinkButton href={`/notes/new?kind=DEBIT&originalId=${doc.id}`} variant="secondary">
            <PlusCircle className="size-4" aria-hidden />
            {t('documents.debitNote')}
          </LinkButton>
        </>
      )}
      {isInvoice && doc.customer && doc.payment && isPositive(doc.payment.due) && can('receipts.manage') && (
        <LinkButton href={`/receipts?pay=${doc.id}&for=${doc.customer.id}`} variant="secondary">
          <ReceiptText className="size-4" aria-hidden />
          {t('receipts.register')}
        </LinkButton>
      )}
      {isInvoice && doc.status === 'REJECTED' && can('documents.manage') && (
        <LinkButton href={`/invoices/new?copy=${doc.id}`}>
          <Copy className="size-4" aria-hidden />
          {t('documents.copy')}
        </LinkButton>
      )}
    </>
  );

  const dash = (v: string | null | undefined) => v || '—';

  return (
    <>
      <PageHeader
        title={title}
        back={list}
        badge={<DocumentStatusStamp status={doc.status} withWarnings={Boolean(doc.zatcaWarnings?.length)} />}
        actions={actions}
      />

      <Sheet>
        <dl className="grid gap-x-5 gap-y-4 px-5 py-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {!isInvoice && (
            <>
              <Detail label={t('documents.original')}>
                {doc.original ? (
                  <Link href={`/invoices/${doc.original.id}`} className="text-ledger hover:underline">
                    <bdi dir="ltr" className="num">
                      {doc.original.number}
                    </bdi>
                  </Link>
                ) : (
                  '—'
                )}
              </Detail>
              {doc.noteType && <Detail label={t('documents.noteType')}>{t(`documents.noteTypes.${doc.noteType}`)}</Detail>}
              <div className="sm:col-span-2">
                <Detail label={t('documents.reason')}>{dash(doc.reason)}</Detail>
              </div>
            </>
          )}
          <Detail label={t('documents.invoiceProfile')}>{t(`documents.profiles.${doc.profile}`)}</Detail>
          <Detail label={t('documents.customer')}>
            {doc.customer ? localName(doc.customer, locale) : <span className="font-normal text-muted">{t('documents.noCustomer')}</span>}
          </Detail>
          {doc.customer?.vatNumber && (
            <Detail label={t('customers.vatNumber')}>
              <span className="num">{doc.customer.vatNumber}</span>
            </Detail>
          )}
          {doc.project && <Detail label={t('documents.project')}>{doc.project.name}</Detail>}
          {doc.purchaseOrder && <Detail label={t('documents.purchaseOrder')}>{doc.purchaseOrder.number}</Detail>}
          <Detail label={t('documents.issueDate')}>
            {doc.issuedAt ? <span className="num">{formatDateTime(doc.issuedAt, locale)}</span> : <span className="font-normal text-muted">{t('documents.issueDateHint')}</span>}
          </Detail>
          <Detail label={t('documents.supplyDate')}>
            <span className="num">{formatDate(doc.supplyDate, locale)}</span>
          </Detail>
          <Detail label={t('documents.dueDate')}>
            <span className="num">{formatDate(doc.dueDate, locale)}</span>
          </Detail>
          <Detail label={t('documents.paymentMethod')}>{t(`documents.paymentMethods.${doc.paymentMethod}`)}</Detail>
          <Detail label={t('documents.createdBy')}>{dash(doc.createdBy)}</Detail>
          {doc.approvedBy && <Detail label={t('documents.approvedBy')}>{doc.approvedBy}</Detail>}
        </dl>
      </Sheet>

      <Block title={t('documents.linesTitle')}>
        <Table>
          <thead>
            <tr>
              <Th num>{t('documents.line.number')}</Th>
              <Th>{t('documents.line.description')}</Th>
              <Th num>{t('documents.line.quantity')}</Th>
              <Th num>{t('documents.line.unitPrice')}</Th>
              <Th num>{t('documents.line.net')}</Th>
              <Th num>{t('documents.line.vatRate')}</Th>
              <Th num>{t('documents.line.vat')}</Th>
              <Th num>{t('documents.line.total')}</Th>
            </tr>
          </thead>
          <tbody>
            {doc.lines.map((l) => (
              <tr key={l.id}>
                <Td num>{l.position}</Td>
                <Td>{l.description}</Td>
                <Td num>{formatQuantity(l.quantity)}</Td>
                <Td num>{formatMoney(l.unitPrice, Math.max(2, (l.unitPrice.split('.')[1] ?? '').replace(/0+$/, '').length))}</Td>
                <Td num>{formatMoney(l.net)}</Td>
                <Td num>{t('documents.vatRateValue', { rate: formatMoney(doc.vatRate, 0) })}</Td>
                <Td num>{formatMoney(l.vat)}</Td>
                <Td num className="font-medium">
                  {formatMoney(l.total)}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
        <div className="border-t border-rule px-5 py-4">
          <TotalsPanel totals={{ ...doc, lines: [] }} pending={false} showDiscount={isInvoice} />
        </div>
      </Block>

      <Block title={t('documents.zatcaTitle')}>
        <div className="space-y-4 px-5 py-5 text-sm">
          {draft && <p className="text-muted">{t('documents.zatcaNone')}</p>}
          {doc.status === 'ISSUED' && (
            <p className="text-st-pending">
              {t('documents.zatcaWaiting')}{' '}
              {doc.attempts > 0 && doc.nextAttemptAt && t('documents.zatcaRetry', { n: doc.attempts, at: formatDateTime(doc.nextAttemptAt, locale) })}
            </p>
          )}
          {doc.decidedAt && (
            <Detail label={doc.status === 'REJECTED' ? t('documents.zatcaRejectedAt') : t('documents.zatcaAcceptedAt')}>
              <span className="num">{formatDateTime(doc.decidedAt, locale)}</span>
            </Detail>
          )}
          {doc.status === 'REJECTED' && <p className="text-muted">{t('documents.rejectedHelp')}</p>}
          <Messages title={t('documents.zatcaErrors')} items={doc.status === 'ISSUED' ? null : doc.zatcaErrors} tone="bad" />
          <Messages title={t('documents.zatcaWarnings')} items={doc.zatcaWarnings} tone="pending" />
          {doc.icv && (
            <dl className="grid gap-x-5 gap-y-3 sm:grid-cols-2">
              <Detail label={t('documents.icv')}>
                <span className="num">{doc.icv}</span>
              </Detail>
              <Detail label={t('documents.uuid')}>
                <span dir="ltr" className="num break-all font-normal">
                  {doc.uuid}
                </span>
              </Detail>
            </dl>
          )}
        </div>
      </Block>

      {isInvoice && doc.payment && (
        <Block title={t('documents.paymentTitle')}>
          <dl className="grid gap-x-5 gap-y-4 px-5 py-5 sm:grid-cols-3">
            <Detail label={t('receipts.total')}>
              <span className="num">{formatMoney(doc.payment.total)}</span>
            </Detail>
            <Detail label={t('receipts.paid')}>
              <span className="num">{formatMoney(doc.payment.paid)}</span>
            </Detail>
            <Detail label={t('receipts.due')}>
              <span className={cx('num', isPositive(doc.payment.due) ? 'text-ledger' : 'text-st-ok')}>{formatMoney(doc.payment.due)}</span>
            </Detail>
          </dl>
          {can('receipts.manage') && (
            <p className="border-t border-rule px-5 py-3 text-xs">
              <Link href={`/receipts?q=${encodeURIComponent(doc.number ?? '')}`} className="text-ledger hover:underline">
                {t('documents.receiptsOfInvoice')}
              </Link>
            </p>
          )}
        </Block>
      )}

      {isInvoice && doc.balance && accepted && (
        <Block title={t('documents.balanceTitle')}>
          <dl className="grid gap-x-5 gap-y-4 px-5 py-5 sm:grid-cols-2 lg:grid-cols-4">
            {(['total', 'credited', 'debited', 'available'] as const).map((k) => (
              <Detail key={k} label={t(`documents.balance.${k}`)}>
                <span className="num">{formatMoney(doc.balance![k])}</span>
              </Detail>
            ))}
          </dl>
          <div className="border-t border-rule">
            <h3 className="px-5 pt-4 text-sm font-semibold">{t('documents.notesTitle')}</h3>
            {doc.notes.length === 0 ? (
              <p className="px-5 py-4 text-sm text-muted">{t('documents.noNotes')}</p>
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>{t('documents.number')}</Th>
                    <Th>{t('documents.profile')}</Th>
                    <Th num>{t('documents.total')}</Th>
                    <Th>{t('documents.status')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {doc.notes.map((n) => (
                    <tr key={n.id}>
                      <Td>
                        <Link href={documentHref(n)} className="font-medium hover:text-ledger hover:underline">
                          {n.number ? <bdi dir="ltr" className="num">{n.number}</bdi> : t('documents.draftNumber')}
                        </Link>
                      </Td>
                      <Td>{n.noteType ? `${t(`documents.kinds.${n.kind}`)} — ${t(`documents.noteTypes.${n.noteType}`)}` : t(`documents.kinds.${n.kind}`)}</Td>
                      <Td num>{formatMoney(n.taxInclusive)}</Td>
                      <Td>
                        <DocumentStatusStamp status={n.status} />
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </div>
        </Block>
      )}

      <Block title={t('documents.eventsTitle')}>
        <ol className="space-y-2 px-5 py-5 text-sm">
          {doc.events.map((e, i) => (
            <li key={i} className="flex flex-wrap gap-x-3">
              <span className="num w-44 shrink-0 text-muted">{formatDateTime(e.at, locale)}</span>
              <span className="font-medium">{t.has(`documents.events.${e.action}`) ? t(`documents.events.${e.action}`) : e.action}</span>
              <span className="text-muted">{e.by ?? t('documents.system')}</span>
            </li>
          ))}
        </ol>
      </Block>
    </>
  );
}

function Messages({ title, items, tone }: { title: string; items: { code: string | null; message: string }[] | null; tone: 'bad' | 'pending' }) {
  if (!items?.length) return null;
  return (
    <div>
      <h3 className={cx('mb-2 text-sm font-semibold', tone === 'bad' ? 'text-st-bad' : 'text-st-pending')}>{title}</h3>
      <ul className="space-y-1.5">
        {items.map((m, i) => (
          <li key={i} dir="ltr" className="rounded-md bg-paper px-3 py-2 text-start text-xs leading-relaxed">
            {m.code && <span className="num me-2 font-semibold">{m.code}</span>}
            {m.message}
          </li>
        ))}
      </ul>
    </div>
  );
}
