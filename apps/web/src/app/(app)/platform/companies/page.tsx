import { Plus } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { EmptyState, LinkButton, PageHeader, Sheet, Table, Td, Th } from '@/components/ui';
import { apiGet } from '@/lib/api.server';
import { formatDate } from '@/lib/format';
import { requirePlatformAdmin } from '@/lib/guards';
import type { CompanyRow } from '@/lib/types';
import { CompanyStatus } from './company-status';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('companies'))('title') };
}

export default async function CompaniesPage() {
  await requirePlatformAdmin();
  const [companies, t, locale] = await Promise.all([apiGet<CompanyRow[]>('/platform/companies'), getTranslations('companies'), getLocale()]);

  const newButton = (
    <LinkButton href="/platform/companies/new">
      <Plus className="size-4" aria-hidden />
      {t('new')}
    </LinkButton>
  );

  return (
    <>
      <PageHeader title={t('title')} actions={newButton} />
      <Sheet>
        {companies.length === 0 ? (
          <EmptyState>{t('empty')}</EmptyState>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{t('name')}</Th>
                <Th>{t('vatNumber')}</Th>
                <Th className="text-center">{t('branches')}</Th>
                <Th className="text-center">{t('users')}</Th>
                <Th>{t('subscriptionEnd')}</Th>
                <Th>{t('status')}</Th>
              </tr>
            </thead>
            <tbody>
              {companies.map((c) => (
                <tr key={c.id} className="hover:bg-paper/70">
                  <Td>
                    <Link href={`/platform/companies/${c.id}`} className="font-medium text-ink hover:text-ledger hover:underline">
                      {locale === 'ar' ? c.nameAr : c.nameEn}
                    </Link>
                  </Td>
                  <Td className="num" >
                    <span dir="ltr">{c.vatNumber}</span>
                  </Td>
                  <Td className="text-center">{c.branchCount}</Td>
                  <Td className="text-center">{c.userCount}</Td>
                  <Td>{formatDate(c.subscriptionEnd, locale)}</Td>
                  <Td>
                    <CompanyStatus status={c.status} subscriptionEnd={c.subscriptionEnd} />
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Sheet>
    </>
  );
}
