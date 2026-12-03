'use client';

import { Eye, Plus } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { PrintActions } from '@/components/document-actions';
import { Form, SelectField, TextField } from '@/components/form';
import { DateFilter, FilterSelect, ListToolbar, Pager } from '@/components/list';
import { Modal } from '@/components/modal';
import { Button, Detail, EmptyState, PageHeader, Section, Sheet, Table, Td, Th } from '@/components/ui';
import { api } from '@/lib/api.client';
import { formatDate, formatDateTime, formatMoney, localName, riyadhToday } from '@/lib/format';
import type { CustomerOption, DueInvoice, Paged, ReceiptDetail, ReceiptMethod, ReceiptRow } from '@/lib/types';

const METHODS: ReceiptMethod[] = ['CASH', 'BANK_TRANSFER', 'CARD', 'OTHER'];

type Bank = { bankName: string; iban: string } | null;
type Open = { mode: 'new'; pay: { invoiceId: string; customerId: string } | null } | { mode: 'view'; id: string } | null;

/** Receipt vouchers (docs/UI_PLAN.md §3.4). */
export function ReceiptsView({
  list,
  customers,
  bank,
  params,
  pay,
}: {
  list: Paged<ReceiptRow>;
  customers: CustomerOption[];
  bank: Bank;
  params: Record<'q' | 'customerId' | 'paymentMethod' | 'from' | 'to' | 'page', string | undefined>;
  pay: { invoiceId: string; customerId: string } | null;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState<Open>(pay ? { mode: 'new', pay } : null);
  const filters = { q: params.q, customerId: params.customerId, paymentMethod: params.paymentMethod, from: params.from, to: params.to };
  const filtered = Object.values(filters).some(Boolean);

  function close() {
    setOpen(null);
    // The invoice's "record a receipt" link: once used, the address goes back to the plain list.
    if (pay) router.replace(pathname, { scroll: false });
  }

  const newButton = (
    <Button onClick={() => setOpen({ mode: 'new', pay: null })}>
      <Plus className="size-4" aria-hidden />
      {t('receipts.new')}
    </Button>
  );

  return (
    <>
      <PageHeader title={t('receipts.title')} actions={newButton} />
      <Sheet>
        <ListToolbar q={params.q} searchHint={t('receipts.searchHint')} active={filtered}>
          <FilterSelect name="customerId" label={t('receipts.customer')} value={params.customerId} options={customers.map((c) => ({ value: c.id, label: localName(c, locale) }))} />
          <FilterSelect name="paymentMethod" label={t('receipts.method')} value={params.paymentMethod} options={METHODS.map((m) => ({ value: m, label: t(`receipts.methods.${m}`) }))} />
          <DateFilter name="from" label={t('documents.from')} value={params.from} />
          <DateFilter name="to" label={t('documents.to')} value={params.to} />
        </ListToolbar>
        {list.total === 0 ? (
          filtered ? <EmptyState>{t('list.noResults')}</EmptyState> : <EmptyState action={newButton}>{t('receipts.empty')}</EmptyState>
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>{t('receipts.number')}</Th>
                  <Th num>{t('receipts.date')}</Th>
                  <Th>{t('receipts.customer')}</Th>
                  <Th>{t('receipts.invoice')}</Th>
                  <Th num>{t('receipts.amount')}</Th>
                  <Th>{t('receipts.method')}</Th>
                  <Th>{t('receipts.bank')}</Th>
                  <Th>
                    <span className="sr-only">{t('common.actions')}</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {list.items.map((r) => (
                  <tr key={r.id} className="hover:bg-paper/70">
                    <Td>
                      <button type="button" onClick={() => setOpen({ mode: 'view', id: r.id })} className="font-medium hover:text-ledger hover:underline">
                        <bdi dir="ltr" className="num whitespace-nowrap">
                          {r.number}
                        </bdi>
                      </button>
                    </Td>
                    <Td num>{formatDate(r.date, locale)}</Td>
                    <Td>{localName(r.customer, locale)}</Td>
                    <Td>
                      <Link href={`/invoices/${r.invoice.id}`} className="hover:text-ledger hover:underline">
                        <bdi dir="ltr" className="num whitespace-nowrap">
                          {r.invoice.number}
                        </bdi>
                      </Link>
                    </Td>
                    <Td num className="font-medium">
                      {formatMoney(r.amount)}
                    </Td>
                    <Td>{t(`receipts.methods.${r.paymentMethod}`)}</Td>
                    <Td>{r.bankName ?? '—'}</Td>
                    <Td className="text-end">
                      <Button variant="ghost" className="h-8 px-2" onClick={() => setOpen({ mode: 'view', id: r.id })} aria-label={`${t('receipts.view')}: ${r.number}`}>
                        <Eye className="size-4" aria-hidden />
                        {t('receipts.view')}
                      </Button>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <Pager page={list.page} pageSize={list.pageSize} total={list.total} params={filters} />
          </>
        )}
      </Sheet>

      <Modal open={open?.mode === 'new'} onOpenChangeAction={(o) => !o && close()} title={t('receipts.new')}>
        {open?.mode === 'new' && (
          <ReceiptForm
            customers={customers}
            bank={bank}
            pay={open.pay}
            onSavedAction={(id) => {
              setOpen({ mode: 'view', id });
              if (pay) router.replace(pathname, { scroll: false });
              router.refresh();
            }}
          />
        )}
      </Modal>
      <ReceiptModal id={open?.mode === 'view' ? open.id : null} onCloseAction={close} />
    </>
  );
}

function ReceiptForm({
  customers,
  bank,
  pay,
  onSavedAction,
}: {
  customers: CustomerOption[];
  bank: Bank;
  pay: { invoiceId: string; customerId: string } | null;
  onSavedAction: (id: string) => void;
}) {
  const t = useTranslations('receipts');
  const locale = useLocale();
  const [customerId, setCustomerId] = useState(pay?.customerId ?? '');
  const [invoices, setInvoices] = useState<DueInvoice[] | null>(null);
  const [invoiceId, setInvoiceId] = useState('');
  const [method, setMethod] = useState<ReceiptMethod>('CASH');
  const invoice = invoices?.find((i) => i.id === invoiceId);

  useEffect(() => {
    if (!customerId) return;
    let live = true;
    api<DueInvoice[]>('GET', `/receipts/options/invoices?customerId=${encodeURIComponent(customerId)}`)
      .then((rows) => {
        if (!live) return;
        setInvoices(rows);
        const preset = pay && pay.customerId === customerId ? rows.find((r) => r.id === pay.invoiceId) : undefined;
        if (preset) setInvoiceId(preset.id);
        else if (rows.length === 1) setInvoiceId(rows[0]!.id);
      })
      .catch(() => live && setInvoices([]));
    return () => {
      live = false;
    };
  }, [customerId, pay]);

  async function save(data: FormData) {
    const body = {
      date: String(data.get('date') ?? ''),
      customerId,
      invoiceId,
      amount: String(data.get('amount') ?? '').trim(),
      paymentMethod: method,
      description: String(data.get('description') ?? ''),
    };
    const created = await api<{ id: string }>('POST', '/receipts', body);
    onSavedAction(created.id);
  }

  if (customers.length === 0) {
    return (
      <p className="px-5 py-6 text-sm text-muted">
        <Link href="/customers/new" className="text-ledger hover:underline">
          {t('noCustomers')}
        </Link>
      </p>
    );
  }

  const today = riyadhToday();
  return (
    <Form action={save} submitLabel={t('create')}>
      <Section narrow>
        <TextField name="date" type="date" label={t('date')} required defaultValue={today} max={today} />
        <SelectField
          name="customerId"
          label={t('customer')}
          required
          value={customerId}
          onValueChange={(v) => {
            setCustomerId(v);
            setInvoices(null);
            setInvoiceId('');
          }}
          placeholder={t('chooseCustomer')}
          options={customers.map((c) => ({ value: c.id, label: localName(c, locale) }))}
        />
        {customerId && (
          <SelectField
            name="invoiceId"
            label={t('dueInvoice')}
            required
            value={invoiceId}
            onValueChange={setInvoiceId}
            disabled={!invoices || invoices.length === 0}
            placeholder={!invoices ? t('loadingInvoices') : invoices.length === 0 ? t('noDueInvoices') : t('chooseInvoice')}
            options={(invoices ?? []).map((i) => ({ value: i.id, label: t('invoiceOption', { number: i.number ?? '', due: formatMoney(i.due) }) }))}
          />
        )}
        {invoice && (
          <dl className="grid grid-cols-3 gap-3 rounded-md border border-rule bg-paper/60 px-3 py-2.5 text-sm" aria-label={t('balanceTitle')}>
            <Detail label={t('total')}>
              <span className="num">{formatMoney(invoice.total)}</span>
            </Detail>
            <Detail label={t('paid')}>
              <span className="num">{formatMoney(invoice.paid)}</span>
            </Detail>
            <Detail label={t('due')}>
              <span className="num text-ledger">{formatMoney(invoice.due)}</span>
            </Detail>
          </dl>
        )}
        <TextField
          name="amount"
          label={`${t('amount')} (${t('currency')})`}
          required
          inputMode="decimal"
          dir="ltr"
          autoComplete="off"
          {...(invoice ? { placeholder: invoice.due } : {})}
        />
        <SelectField
          name="paymentMethod"
          label={t('method')}
          required
          value={method}
          onValueChange={(v) => setMethod(v as ReceiptMethod)}
          options={METHODS.map((m) => ({ value: m, label: t(`methods.${m}`) }))}
        />
        {method === 'BANK_TRANSFER' &&
          (bank ? (
            <dl className="text-sm">
              <Detail label={t('bank')}>
                {bank.bankName}{' '}
                <bdi dir="ltr" className="num text-xs font-normal text-muted">
                  {bank.iban}
                </bdi>
              </Detail>
            </dl>
          ) : (
            <p className="text-xs text-st-bad">{t('noBank')}</p>
          ))}
        <TextField name="description" label={t('description')} required maxLength={500} hint={t('descriptionHint')} />
      </Section>
    </Form>
  );
}

/** A receipt's details with print and PDF. */
function ReceiptModal({ id, onCloseAction }: { id: string | null; onCloseAction: () => void }) {
  const t = useTranslations('receipts');
  const tc = useTranslations('common');
  const locale = useLocale();
  const [receipt, setReceipt] = useState<ReceiptDetail | null>(null);

  useEffect(() => {
    if (!id) return;
    let live = true;
    void api<ReceiptDetail>('GET', `/receipts/${id}`).then((r) => live && setReceipt(r));
    return () => {
      live = false;
    };
  }, [id]);

  const shown = receipt && receipt.id === id ? receipt : null;
  return (
    <Modal open={id !== null} onOpenChangeAction={(o) => !o && onCloseAction()} title={shown ? t('viewTitle', { number: shown.number }) : t('title')}>
      {!shown ? (
        <p className="px-5 py-6 text-sm text-muted">{tc('loading')}</p>
      ) : (
        <>
          <dl className="grid gap-4 px-5 py-4 text-sm sm:grid-cols-2">
            <Detail label={t('number')}>
              <bdi dir="ltr" className="num">
                {shown.number}
              </bdi>
            </Detail>
            <Detail label={t('date')}>{formatDate(shown.date, locale)}</Detail>
            <Detail label={t('customer')}>{localName(shown.customer, locale)}</Detail>
            <Detail label={t('invoice')}>
              <Link href={`/invoices/${shown.invoice.id}`} className="hover:text-ledger hover:underline">
                <bdi dir="ltr" className="num">
                  {shown.invoice.number}
                </bdi>
              </Link>
            </Detail>
            <Detail label={t('amount')}>
              <span className="num">{formatMoney(shown.amount)}</span> <span className="text-xs font-normal text-muted">{t('currency')}</span>
            </Detail>
            <Detail label={t('method')}>{t(`methods.${shown.paymentMethod}`)}</Detail>
            {shown.bankName && (
              <Detail label={t('bank')}>
                {shown.bankName}{' '}
                {shown.bankIban && (
                  <bdi dir="ltr" className="num block text-xs font-normal text-muted">
                    {shown.bankIban}
                  </bdi>
                )}
              </Detail>
            )}
            <div className="sm:col-span-2">
              <Detail label={t('description')}>{shown.description}</Detail>
            </div>
            <Detail label={t('createdBy')}>{shown.createdBy ?? '—'}</Detail>
            <Detail label={t('createdAt')}>{formatDateTime(shown.createdAt, locale)}</Detail>
          </dl>
          <div className="flex flex-wrap items-center gap-3 border-t border-rule px-5 py-4">
            <PrintActions href={`/api/receipts/${shown.id}/pdf`} />
          </div>
        </>
      )}
    </Modal>
  );
}
