import { MinusCircle, PlusCircle } from 'lucide-react';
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
  return { title: (await getTranslations('notes'))('title') };
}

/** Credit and debit notes (docs/UI_PLAN.md §3.3): tabs credit | debit, filter by credit type. */
export default async function NotesPage({ searchParams }: { searchParams: SearchParams }) {
  const me = await requireCompanyUser('documents.view');
  const params = pickParams(await searchParams, ['q', 'kind', 'tab', 'noteType', 'customerId', 'from', 'to', 'page'] as const);
  const [list, customers, t, locale] = await Promise.all([
    apiGet<DocumentPage>(`/notes${toQuery(params)}`),
    apiGet<CustomerOption[]>('/documents/options/customers'),
    getTranslations(),
    getLocale(),
  ]);
  const { kind, q, tab, noteType, customerId, from, to } = params;
  const filters = { q, tab, noteType, customerId, from, to };
  const filtered = Object.values(filters).some(Boolean);
  const canCreate = me.permissions.includes('documents.manage');
  const buttons = canCreate ? (
    <>
      <LinkButton href="/notes/new?kind=CREDIT" variant={kind === 'DEBIT' ? 'secondary' : 'primary'}>
        <MinusCircle className="size-4" aria-hidden />
        {t('notes.newCredit')}
      </LinkButton>
      <LinkButton href="/notes/new?kind=DEBIT" variant={kind === 'DEBIT' ? 'primary' : 'secondary'}>
        <PlusCircle className="size-4" aria-hidden />
        {t('notes.newDebit')}
      </LinkButton>
    </>
  ) : undefined;

  return (
    <>
      <PageHeader title={t('notes.title')} actions={buttons} />
      <Sheet>
        <QuickTabs
          tabs={[
            { key: 'all', label: t('documents.tabs.all'), href: listHref('/notes', params, { kind: undefined, noteType: undefined }), active: !kind },
            { key: 'CREDIT', label: t('notes.credit'), href: listHref('/notes', params, { kind: 'CREDIT' }), active: kind === 'CREDIT' },
            { key: 'DEBIT', label: t('notes.debit'), href: listHref('/notes', params, { kind: 'DEBIT', noteType: undefined }), active: kind === 'DEBIT' },
          ]}
        />
        <ListToolbar q={params.q} searchHint={t('notes.searchHint')} active={filtered}>
          <FilterSelect
            name="tab"
            label={t('documents.status')}
            value={params.tab}
            options={(['review', 'accepted', 'rejected', 'pending'] as const).map((v) => ({ value: v, label: t(`documents.tabs.${v}`) }))}
          />
          {kind !== 'DEBIT' && (
            <FilterSelect
              name="noteType"
              label={t('documents.noteType')}
              value={params.noteType}
              options={(['RETURN', 'DISCOUNT', 'PRICE', 'CANCEL'] as const).map((v) => ({ value: v, label: t(`documents.noteTypes.${v}`) }))}
            />
          )}
          <FilterSelect name="customerId" label={t('documents.customer')} value={params.customerId} options={customers.map((c) => ({ value: c.id, label: localName(c, locale) }))} />
          <DateFilter name="from" label={t('documents.from')} value={params.from} />
          <DateFilter name="to" label={t('documents.to')} value={params.to} />
        </ListToolbar>
        {list.total === 0 ? (
          <EmptyState>{filtered || kind ? t('list.noResults') : t('notes.empty')}</EmptyState>
        ) : (
          <>
            <DocumentTable items={list.items} locale={locale} notes />
            <Pager page={list.page} pageSize={list.pageSize} total={list.total} params={{ ...filters, kind }} />
          </>
        )}
      </Sheet>
    </>
  );
}
