import { Pencil } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { DocumentTable, listHref, QuickTabs } from '@/components/documents';
import { DateFilter, FilterBar, Pager } from '@/components/list';
import { Detail, LinkButton, PageHeader, Sheet, Stamp, Table, Td, Th } from '@/components/ui';
import { apiGet } from '@/lib/api.server';
import { formatDate, formatMoney, localName } from '@/lib/format';
import { requireCompanyUser } from '@/lib/guards';
import { pickParams, toQuery, type SearchParams } from '@/lib/list';
import type { Customer, DocumentPage, Paged, ReceiptRow, Statement } from '@/lib/types';

type Props = { params: Promise<{ id: string }>; searchParams: SearchParams };
type Tab = 'projects' | 'invoices' | 'receipts' | 'statement';

const load = async (params: Props['params']) => apiGet<Customer>(`/customers/${encodeURIComponent((await params).id)}`);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await requireCompanyUser('masterdata.manage');
  return { title: localName(await load(params), await getLocale()) };
}

/** A customer (docs/UI_PLAN.md §3.5): details, then tabs for projects · invoices · receipts · statement. */
export default async function CustomerPage({ params, searchParams }: Props) {
  const me = await requireCompanyUser('masterdata.manage');
  const [c, t, locale] = await Promise.all([load(params), getTranslations(), getLocale()]);
  const can = (p: string) => me.permissions.includes(p as never);
  // Each tab shows only to those who may see what it holds.
  const tabs: Tab[] = ['projects', ...(can('documents.view') ? (['invoices'] as const) : []), ...(can('receipts.manage') ? (['receipts'] as const) : []), ...(can('documents.view') ? (['statement'] as const) : [])];
  const query = pickParams(await searchParams, ['tab', 'page', 'from', 'to'] as const);
  const tab: Tab = tabs.find((k) => k === query.tab) ?? 'projects';
  const base = `/customers/${c.id}`;
  const dash = (v: string | null) => v ?? '—';
  const address = [c.buildingNumber, c.street, c.district, c.city, c.postalCode].filter(Boolean).join('، ');
  const hasEnglish = Boolean(c.streetEn || c.cityEn || c.regionEn);
  const addressEn = [c.buildingNumber, c.streetEn, c.regionEn, c.cityEn, c.postalCode].filter(Boolean).join(', ');

  return (
    <>
      <PageHeader
        title={localName(c, locale)}
        back={{ href: '/customers', label: t('customers.title') }}
        badge={<Stamp tone="info">{t(`customers.types.${c.type}`)}</Stamp>}
        actions={
          <LinkButton href={`/customers/${c.id}/edit`} variant="secondary">
            <Pencil className="size-4" aria-hidden />
            {t('common.edit')}
          </LinkButton>
        }
      />
      <Sheet>
        <div className="border-b border-rule px-5 py-3">
          <h2 className="text-base font-semibold">{t('customers.details')}</h2>
        </div>
        <dl className="grid gap-x-5 gap-y-4 px-5 py-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          <Detail label={t('customers.nameAr')}>{c.nameAr}</Detail>
          <Detail label={t('customers.nameEn')}>
            <span dir="ltr">{c.nameEn}</span>
          </Detail>
          <Detail label={t('customers.vatNumber')}>
            <span className="num">{dash(c.vatNumber)}</span>
          </Detail>
          <Detail label={t('customers.crNumber')}>
            <span className="num">{dash(c.crNumber)}</span>
          </Detail>
          <Detail label={t('customers.otherId')}>{dash(c.otherId)}</Detail>
          <Detail label={t('customers.phone')}>
            <span dir="ltr" className="num">
              {dash(c.phone)}
            </span>
          </Detail>
          <Detail label={t('customers.email')}>
            <span dir="ltr">{dash(c.email)}</span>
          </Detail>
          <Detail label={t('customers.website')}>
            <span dir="ltr">{dash(c.website)}</span>
          </Detail>
          <div className="sm:col-span-2">
            <Detail label={t('customers.address')}>{address || '—'}</Detail>
          </div>
          {hasEnglish && (
            <div className="sm:col-span-2">
              <Detail label={`${t('customers.address')} (${t('common.english')})`}>
                <span dir="ltr">{addressEn}</span>
              </Detail>
            </div>
          )}
          <Detail label={t('customers.createdAt')}>{formatDate(c.createdAt, locale)}</Detail>
          {c.notes && (
            <div className="col-span-full">
              <Detail label={t('customers.notes')}>
                <span className="whitespace-pre-line font-normal">{c.notes}</span>
              </Detail>
            </div>
          )}
        </dl>
      </Sheet>

      <Sheet className="mt-5">
        <QuickTabs tabs={tabs.map((key) => ({ key, label: t(`customers.tabs.${key}`), href: listHref(base, {}, { tab: key === 'projects' ? undefined : key }), active: tab === key }))} />
        {tab === 'projects' && <ProjectsTab projects={c.projects} />}
        {tab === 'invoices' && <InvoicesTab customerId={c.id} page={query.page} locale={locale} />}
        {tab === 'receipts' && <ReceiptsTab customerId={c.id} page={query.page} locale={locale} />}
        {tab === 'statement' && <StatementTab customerId={c.id} from={query.from} to={query.to} locale={locale} />}
      </Sheet>
    </>
  );
}

async function ProjectsTab({ projects }: { projects: Customer['projects'] }) {
  const t = await getTranslations();
  if (projects.length === 0) return <p className="px-5 py-6 text-sm text-muted">{t('customers.noProjects')}</p>;
  return (
    <Table>
      <thead>
        <tr>
          <Th>{t('projects.name')}</Th>
          <Th num>{t('projects.purchaseOrders')}</Th>
        </tr>
      </thead>
      <tbody>
        {projects.map((p) => (
          <tr key={p.id} className="hover:bg-paper/70">
            <Td>{p.name}</Td>
            <Td num>
              <Link href={`/purchase-orders?projectId=${p.id}`} className="hover:text-ledger hover:underline">
                {p._count.purchaseOrders}
              </Link>
            </Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

async function InvoicesTab({ customerId, page, locale }: { customerId: string; page: string | undefined; locale: string }) {
  const [t, list] = await Promise.all([getTranslations(), apiGet<DocumentPage>(`/invoices${toQuery({ customerId, page })}`)]);
  if (list.total === 0) return <p className="px-5 py-6 text-sm text-muted">{t('customers.noInvoices')}</p>;
  return (
    <>
      <DocumentTable items={list.items} locale={locale} />
      <Pager page={list.page} pageSize={list.pageSize} total={list.total} params={{ tab: 'invoices' }} />
    </>
  );
}

async function ReceiptsTab({ customerId, page, locale }: { customerId: string; page: string | undefined; locale: string }) {
  const [t, list] = await Promise.all([getTranslations(), apiGet<Paged<ReceiptRow>>(`/receipts${toQuery({ customerId, page })}`)]);
  if (list.total === 0) return <p className="px-5 py-6 text-sm text-muted">{t('customers.noReceipts')}</p>;
  return (
    <>
      <Table>
        <thead>
          <tr>
            <Th>{t('receipts.number')}</Th>
            <Th num>{t('receipts.date')}</Th>
            <Th>{t('receipts.invoice')}</Th>
            <Th num>{t('receipts.amount')}</Th>
            <Th>{t('receipts.method')}</Th>
            <Th>{t('receipts.description')}</Th>
          </tr>
        </thead>
        <tbody>
          {list.items.map((r) => (
            <tr key={r.id} className="hover:bg-paper/70">
              <Td>
                <Link href={`/receipts?q=${encodeURIComponent(r.number)}`} className="font-medium hover:text-ledger hover:underline">
                  <bdi dir="ltr" className="num whitespace-nowrap">
                    {r.number}
                  </bdi>
                </Link>
              </Td>
              <Td num>{formatDate(r.date, locale)}</Td>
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
              <Td>{r.description}</Td>
            </tr>
          ))}
        </tbody>
      </Table>
      <Pager page={list.page} pageSize={list.pageSize} total={list.total} params={{ tab: 'receipts' }} />
    </>
  );
}

/** Statement of account: each entry with a running balance; a period carries the earlier ones in. */
async function StatementTab({ customerId, from, to, locale }: { customerId: string; from: string | undefined; to: string | undefined; locale: string }) {
  const [t, st] = await Promise.all([getTranslations(), apiGet<Statement>(`/customers/${encodeURIComponent(customerId)}/statement${toQuery({ from, to })}`)]);
  const href = (e: Statement['entries'][number]) => (e.type === 'RECEIPT' ? `/receipts?q=${encodeURIComponent(e.number)}` : e.type === 'INVOICE' ? `/invoices/${e.id}` : `/notes/${e.id}`);
  const amount = (v: string) => (v === '0.00' ? '' : formatMoney(v));
  return (
    <>
      <FilterBar keys={['from', 'to']} active={Boolean(from || to)}>
        <DateFilter name="from" label={t('documents.from')} value={from} />
        <DateFilter name="to" label={t('documents.to')} value={to} />
      </FilterBar>
      <Table>
        <thead>
          <tr>
            <Th num>{t('statement.date')}</Th>
            <Th>{t('statement.document')}</Th>
            <Th>{t('statement.invoice')}</Th>
            <Th num>{t('statement.debit')}</Th>
            <Th num>{t('statement.credit')}</Th>
            <Th num>{t('statement.balance')}</Th>
          </tr>
        </thead>
        <tbody>
          {from && (
            <tr className="bg-paper/60">
              <Td num>{formatDate(from, locale)}</Td>
              <Td className="font-medium">{t('statement.opening')}</Td>
              <Td>{''}</Td>
              <Td num>{''}</Td>
              <Td num>{''}</Td>
              <Td num className="font-medium">
                {formatMoney(st.opening)}
              </Td>
            </tr>
          )}
          {st.entries.length === 0 && (
            <tr>
              <td colSpan={6} className="px-5 py-6 text-sm text-muted">
                {t('statement.empty')}
              </td>
            </tr>
          )}
          {st.entries.map((e) => (
            <tr key={`${e.type}-${e.id}`} className="hover:bg-paper/70">
              <Td num>{formatDate(e.date, locale)}</Td>
              <Td>
                <span className="text-muted">{t(`statement.types.${e.type}`)}</span>{' '}
                <Link href={href(e)} className="font-medium hover:text-ledger hover:underline">
                  <bdi dir="ltr" className="num whitespace-nowrap">
                    {e.number}
                  </bdi>
                </Link>
              </Td>
              <Td>
                {e.invoice ? (
                  <bdi dir="ltr" className="num whitespace-nowrap">
                    {e.invoice.number}
                  </bdi>
                ) : (
                  ''
                )}
              </Td>
              <Td num>{amount(e.debit)}</Td>
              <Td num>{amount(e.credit)}</Td>
              <Td num className="font-medium">
                {formatMoney(e.balance)}
              </Td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-rule-strong font-semibold">
            <Td>{''}</Td>
            <Td>{t('statement.totals')}</Td>
            <Td>{''}</Td>
            <Td num>{formatMoney(st.debit)}</Td>
            <Td num>{formatMoney(st.credit)}</Td>
            <Td num>{formatMoney(st.closing)}</Td>
          </tr>
        </tfoot>
      </Table>
    </>
  );
}
