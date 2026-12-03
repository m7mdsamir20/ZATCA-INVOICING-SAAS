import type { Metadata } from 'next';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { documentHref, listHref, QuickTabs } from '@/components/documents';
import { DateFilter, FilterBar, FilterSelect, Pager } from '@/components/list';
import { PageHeader, Sheet, Table, Td, Th } from '@/components/ui';
import { apiGet } from '@/lib/api.server';
import { formatDate, formatMoney, localName, riyadhToday } from '@/lib/format';
import { requireCompanyUser } from '@/lib/guards';
import { pickParams, toQuery, type SearchParams } from '@/lib/list';
import type { CustomerOption, DocumentReport, ReceiptReport, VatReport } from '@/lib/types';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('reports'))('title') };
}

const REPORTS = ['invoices', 'credit', 'debit', 'receipts', 'vat'] as const;
type Report = (typeof REPORTS)[number];

/** Reports (docs/UI_PLAN.md §3.8): one page, the report chosen at the top, each over a period. */
export default async function ReportsPage({ searchParams }: { searchParams: SearchParams }) {
  await requireCompanyUser('reports.view');
  const params = pickParams(await searchParams, ['report', 'from', 'to', 'customerId', 'profile', 'noteType', 'page'] as const);
  const report: Report = REPORTS.find((r) => r === params.report) ?? 'invoices';
  // The current month until today, unless a period is chosen.
  const today = riyadhToday();
  const from = params.from ?? `${today.slice(0, 8)}01`;
  const to = params.to ?? today;
  const [t, locale, customers] = await Promise.all([getTranslations(), getLocale(), apiGet<CustomerOption[]>('/reports/options/customers')]);
  const filters = { from: params.from, to: params.to, customerId: params.customerId, profile: params.profile, noteType: params.noteType };
  const query = toQuery({ from, to, customerId: report === 'vat' ? undefined : params.customerId, profile: params.profile, noteType: params.noteType, page: params.page });

  return (
    <>
      <PageHeader title={t('reports.title')} />
      <Sheet>
        <QuickTabs
          tabs={REPORTS.map((key) => ({
            key,
            label: t(`reports.tabs.${key}`),
            href: listHref('/reports', { ...filters, noteType: key === 'credit' ? filters.noteType : undefined }, { report: key === 'invoices' ? undefined : key }),
            active: report === key,
          }))}
        />
        <FilterBar keys={['from', 'to', 'customerId', 'profile', 'noteType']} active={Object.values(filters).some(Boolean)}>
          <DateFilter name="from" label={t('documents.from')} value={from} />
          <DateFilter name="to" label={t('documents.to')} value={to} />
          {report !== 'vat' && (
            <FilterSelect name="customerId" label={t('documents.customer')} value={params.customerId} options={customers.map((c) => ({ value: c.id, label: localName(c, locale) }))} />
          )}
          {report !== 'vat' && report !== 'receipts' && (
            <FilterSelect
              name="profile"
              label={t('documents.invoiceProfile')}
              value={params.profile}
              options={(['STANDARD', 'SIMPLIFIED'] as const).map((v) => ({ value: v, label: t(`documents.profiles.${v}`) }))}
            />
          )}
          {report === 'credit' && (
            <FilterSelect
              name="noteType"
              label={t('documents.noteType')}
              value={params.noteType}
              options={(['RETURN', 'DISCOUNT', 'PRICE', 'CANCEL'] as const).map((v) => ({ value: v, label: t(`documents.noteTypes.${v}`) }))}
            />
          )}
        </FilterBar>
        <p className="border-b border-rule px-5 py-2.5 text-xs text-muted">{t('reports.basis')}</p>
        {report === 'vat' ? (
          <VatTable data={await apiGet<VatReport>(`/reports/vat${query}`)} />
        ) : report === 'receipts' ? (
          <ReceiptsTable data={await apiGet<ReceiptReport>(`/reports/receipts${query}`)} locale={locale} filters={{ ...filters, report }} />
        ) : (
          <DocumentsTable data={await apiGet<DocumentReport>(`/reports/${report}${query}`)} notes={report !== 'invoices'} credit={report === 'credit'} locale={locale} filters={{ ...filters, report }} />
        )}
      </Sheet>
    </>
  );
}

const DocNumber = ({ value, href }: { value: string | null; href: string }) => (
  <Link href={href} className="font-medium hover:text-ledger hover:underline">
    <bdi dir="ltr" className="num whitespace-nowrap">
      {value}
    </bdi>
  </Link>
);

async function Empty() {
  const t = await getTranslations('reports');
  return <p className="px-5 py-8 text-sm text-muted">{t('empty')}</p>;
}

async function DocumentsTable({ data, notes, credit, locale, filters }: { data: DocumentReport; notes: boolean; credit: boolean; locale: string; filters: Record<string, string | undefined> }) {
  const t = await getTranslations();
  if (data.total === 0) return <Empty />;
  const span = 3 + (notes ? 1 : 0) + (credit ? 1 : 0);
  return (
    <>
      <Table>
        <thead>
          <tr>
            <Th>{t('documents.number')}</Th>
            <Th num>{t('documents.issueDate')}</Th>
            <Th>{t('documents.customer')}</Th>
            {notes && <Th>{t('documents.original')}</Th>}
            {credit && <Th>{t('documents.noteType')}</Th>}
            <Th>{t('documents.profile')}</Th>
            <Th num>{t('documents.beforeVat')}</Th>
            <Th num>{t('documents.vat')}</Th>
            <Th num>{t('documents.total')}</Th>
          </tr>
        </thead>
        <tbody>
          {data.items.map((d) => (
            <tr key={d.id} className="hover:bg-paper/70">
              <Td>
                <DocNumber value={d.number} href={documentHref(d)} />
              </Td>
              <Td num>{formatDate(d.issueDate, locale)}</Td>
              <Td>{d.customer ? localName(d.customer, locale) : <span className="text-muted">{t('documents.noCustomer')}</span>}</Td>
              {notes && <Td>{d.original ? <DocNumber value={d.original.number} href={`/invoices/${d.original.id}`} /> : '—'}</Td>}
              {credit && <Td>{d.noteType ? t(`documents.noteTypes.${d.noteType}`) : '—'}</Td>}
              <Td>{t(`documents.profiles.${d.profile}`)}</Td>
              <Td num>{formatMoney(d.taxExclusive)}</Td>
              <Td num>{formatMoney(d.taxTotal)}</Td>
              <Td num className="font-medium">
                {formatMoney(d.taxInclusive)}
              </Td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-rule-strong font-semibold">
            <Td>{t('reports.totalCount', { count: data.total })}</Td>
            <td colSpan={span} />
            <Td num>{formatMoney(data.sums.taxExclusive)}</Td>
            <Td num>{formatMoney(data.sums.taxTotal)}</Td>
            <Td num>{formatMoney(data.sums.taxInclusive)}</Td>
          </tr>
        </tfoot>
      </Table>
      <Pager page={data.page} pageSize={data.pageSize} total={data.total} params={filters} />
    </>
  );
}

async function ReceiptsTable({ data, locale, filters }: { data: ReceiptReport; locale: string; filters: Record<string, string | undefined> }) {
  const t = await getTranslations();
  if (data.total === 0) return <Empty />;
  return (
    <>
      <Table>
        <thead>
          <tr>
            <Th>{t('receipts.number')}</Th>
            <Th num>{t('receipts.date')}</Th>
            <Th>{t('receipts.customer')}</Th>
            <Th>{t('receipts.invoice')}</Th>
            <Th>{t('receipts.method')}</Th>
            <Th>{t('receipts.bank')}</Th>
            <Th num>{t('receipts.amount')}</Th>
          </tr>
        </thead>
        <tbody>
          {data.items.map((r) => (
            <tr key={r.id} className="hover:bg-paper/70">
              <Td>
                <DocNumber value={r.number} href={`/receipts?q=${encodeURIComponent(r.number)}`} />
              </Td>
              <Td num>{formatDate(r.date, locale)}</Td>
              <Td>{localName(r.customer, locale)}</Td>
              <Td>
                <DocNumber value={r.invoice.number} href={`/invoices/${r.invoice.id}`} />
              </Td>
              <Td>{t(`receipts.methods.${r.paymentMethod}`)}</Td>
              <Td>{r.bankName ?? '—'}</Td>
              <Td num className="font-medium">
                {formatMoney(r.amount)}
              </Td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-rule-strong font-semibold">
            <Td>{t('reports.totalCount', { count: data.total })}</Td>
            <td colSpan={5} />
            <Td num>{formatMoney(data.sums.amount)}</Td>
          </tr>
        </tfoot>
      </Table>
      <Pager page={data.page} pageSize={data.pageSize} total={data.total} params={filters} />
    </>
  );
}

async function VatTable({ data }: { data: VatReport }) {
  const t = await getTranslations();
  const signed = (kind: string, v: string) => formatMoney(kind === 'CREDIT' && v !== '0.00' ? `-${v}` : v);
  return (
    <Table>
      <thead>
        <tr>
          <Th>{t('reports.vat.document')}</Th>
          <Th>{t('documents.profile')}</Th>
          <Th num>{t('reports.vat.count')}</Th>
          <Th num>{t('reports.vat.taxable')}</Th>
          <Th num>{t('reports.vat.vat')}</Th>
          <Th num>{t('documents.total')}</Th>
        </tr>
      </thead>
      <tbody>
        {data.rows.map((r) => (
          <tr key={`${r.kind}-${r.profile}`}>
            <Td>{t(`reports.vat.kinds.${r.kind}`)}</Td>
            <Td>{t(`documents.profiles.${r.profile}`)}</Td>
            <Td num>{r.count}</Td>
            <Td num>{signed(r.kind, r.taxExclusive)}</Td>
            <Td num>{signed(r.kind, r.taxTotal)}</Td>
            <Td num>{signed(r.kind, r.taxInclusive)}</Td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="border-t-2 border-rule-strong font-semibold">
          <Td>{t('reports.vat.net')}</Td>
          <td colSpan={2} />
          <Td num>{formatMoney(data.net.taxExclusive)}</Td>
          <Td num className="text-ledger">
            {formatMoney(data.net.taxTotal)}
          </Td>
          <Td num>{formatMoney(data.net.taxInclusive)}</Td>
        </tr>
      </tfoot>
    </Table>
  );
}
