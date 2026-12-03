import { Plus } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { FilterSelect, ListToolbar, Pager } from '@/components/list';
import { EmptyState, LinkButton, PageHeader, Sheet, Table, Td, Th } from '@/components/ui';
import { apiGet } from '@/lib/api.server';
import { formatDate, formatMoney, localName } from '@/lib/format';
import { requireCompanyUser } from '@/lib/guards';
import { pickParams, toQuery, type SearchParams } from '@/lib/list';
import type { CustomerListRow, Paged } from '@/lib/types';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('customers'))('title') };
}

export default async function CustomersPage({ searchParams }: { searchParams: SearchParams }) {
  const me = await requireCompanyUser('masterdata.manage');
  // The balance comes from the invoices: shown only to those who may see them (the API sends null).
  const showBalance = me.permissions.includes('documents.view');
  const params = pickParams(await searchParams, ['q', 'type', 'page'] as const);
  const [list, t, locale] = await Promise.all([apiGet<Paged<CustomerListRow>>(`/customers${toQuery(params)}`), getTranslations(), getLocale()]);
  const filtered = Boolean(params.q || params.type);
  const newButton = (
    <LinkButton href="/customers/new">
      <Plus className="size-4" aria-hidden />
      {t('customers.new')}
    </LinkButton>
  );

  return (
    <>
      <PageHeader title={t('customers.title')} actions={newButton} />
      <Sheet>
        <ListToolbar q={params.q} searchHint={t('customers.searchHint')} active={filtered}>
          <FilterSelect
            name="type"
            label={t('customers.type')}
            value={params.type}
            options={(['COMPANY', 'INDIVIDUAL'] as const).map((v) => ({ value: v, label: t(`customers.types.${v}`) }))}
          />
        </ListToolbar>
        {list.total === 0 ? (
          filtered ? <EmptyState>{t('list.noResults')}</EmptyState> : <EmptyState action={newButton}>{t('customers.empty')}</EmptyState>
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>{t('customers.name')}</Th>
                  <Th>{t('customers.type')}</Th>
                  <Th num>{t('customers.vatNumber')}</Th>
                  <Th num>{t('customers.phone')}</Th>
                  <Th>{t('customers.city')}</Th>
                  {showBalance && <Th num>{t('customers.balance')}</Th>}
                  <Th num>{t('customers.createdAt')}</Th>
                </tr>
              </thead>
              <tbody>
                {list.items.map((c) => (
                  <tr key={c.id} className="hover:bg-paper/70">
                    <Td>
                      <Link href={`/customers/${c.id}`} className="font-medium hover:text-ledger hover:underline">
                        {localName(c, locale)}
                      </Link>
                    </Td>
                    <Td>{t(`customers.types.${c.type}`)}</Td>
                    <Td num>{c.vatNumber ?? '—'}</Td>
                    <Td num>
                      <span dir="ltr">{c.phone ?? '—'}</span>
                    </Td>
                    <Td>{locale === 'ar' ? c.city : (c.cityEn ?? c.city)}</Td>
                    {showBalance && (
                      <Td num className="font-medium">
                        {formatMoney(c.balance)}
                      </Td>
                    )}
                    <Td num>{formatDate(c.createdAt, locale)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <Pager page={list.page} pageSize={list.pageSize} total={list.total} params={{ q: params.q, type: params.type }} />
          </>
        )}
      </Sheet>
    </>
  );
}
