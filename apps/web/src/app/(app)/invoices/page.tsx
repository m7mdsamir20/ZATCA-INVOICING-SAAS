import { Plus } from 'lucide-react';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { DocumentTable, listHref, QuickTabs } from '@/components/documents';
import { DateFilter, FilterSelect, ListToolbar, Pager } from '@/components/list';
import { EmptyState, LinkButton, PageHeader, Sheet } from '@/components/ui';
import { apiGet } from '@/lib/api.server';
import { localName } from '@/lib/format';
import { requireCompanyUser } from '@/lib/guards';
import { pickParams, toQuery, type SearchParams } from '@/lib/list';
import type { CustomerOption, DocumentPage } from '@/lib/types';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('invoices'))('title') };
}

const TABS = ['review', 'accepted', 'rejected', 'pending'] as const;

/** Sales invoices (docs/UI_PLAN.md §2–3.2): one page, the table is the page. */
export default async function InvoicesPage({ searchParams }: { searchParams: SearchParams }) {
  const me = await requireCompanyUser('documents.view');
  const params = pickParams(await searchParams, ['q', 'tab', 'profile', 'customerId', 'from', 'to', 'page'] as const);
  const [list, customers, t, locale] = await Promise.all([
    apiGet<DocumentPage>(`/invoices${toQuery(params)}`),
    apiGet<CustomerOption[]>('/documents/options/customers'),
    getTranslations(),
    getLocale(),
  ]);
  const { tab, q, profile, customerId, from, to } = params;
  const filters = { q, profile, customerId, from, to };
  const filtered = Object.values(filters).some(Boolean);
  const canCreate = me.permissions.includes('documents.manage');
  const newButton = canCreate ? (
    <LinkButton href="/invoices/new">
      <Plus className="size-4" aria-hidden />
      {t('invoices.new')}
    </LinkButton>
  ) : undefined;
  const counts: Record<string, number | undefined> = { review: list.counts.review, rejected: list.counts.rejected, pending: list.counts.pending };

  return (
    <>
      <PageHeader title={t('invoices.title')} actions={newButton} />
      <Sheet>
        <QuickTabs
          tabs={[
            { key: 'all', label: t('documents.tabs.all'), href: listHref('/invoices', params, { tab: undefined }), active: !tab },
            ...TABS.map((key) => ({
              key,
              label: t(`documents.tabs.${key}`),
              ...(counts[key] ? { count: counts[key] } : {}),
              href: listHref('/invoices', params, { tab: key }),
              active: tab === key,
            })),
          ]}
        />
        <ListToolbar q={params.q} searchHint={t('invoices.searchHint')} active={filtered}>
          <FilterSelect
            name="profile"
            label={t('documents.invoiceProfile')}
            value={params.profile}
            options={(['STANDARD', 'SIMPLIFIED'] as const).map((v) => ({ value: v, label: t(`documents.profiles.${v}`) }))}
          />
          <FilterSelect name="customerId" label={t('documents.customer')} value={params.customerId} options={customers.map((c) => ({ value: c.id, label: localName(c, locale) }))} />
          <DateFilter name="from" label={t('documents.from')} value={params.from} />
          <DateFilter name="to" label={t('documents.to')} value={params.to} />
        </ListToolbar>
        {list.total === 0 ? (
          filtered ? (
            <EmptyState>{t('list.noResults')}</EmptyState>
          ) : tab ? (
            <EmptyState>{t('invoices.emptyTab')}</EmptyState>
          ) : (
            <EmptyState action={newButton}>{t('invoices.empty')}</EmptyState>
          )
        ) : (
          <>
            <DocumentTable items={list.items} locale={locale} />
            <Pager page={list.page} pageSize={list.pageSize} total={list.total} params={{ ...filters, tab }} />
          </>
        )}
      </Sheet>
    </>
  );
}
