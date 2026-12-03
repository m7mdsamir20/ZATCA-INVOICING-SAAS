import { Plus } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { EmptyState, LinkButton, Sheet, Stamp, Table, Td, Th } from '@/components/ui';
import { apiGet } from '@/lib/api.server';
import { formatDate, localName } from '@/lib/format';
import { requireCompanyUser } from '@/lib/guards';
import type { Branch } from '@/lib/types';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('branches'))('title') };
}

export default async function BranchesPage() {
  await requireCompanyUser('settings.manage');
  const [branches, t, locale] = await Promise.all([apiGet<Branch[]>('/company/branches'), getTranslations(), getLocale()]);
  const newButton = (
    <LinkButton href="/settings/branches/new">
      <Plus className="size-4" aria-hidden />
      {t('branches.new')}
    </LinkButton>
  );

  return (
    <Sheet>
      <div className="flex items-center justify-between gap-3 border-b border-rule px-5 py-3">
        <h2 className="text-base font-semibold">{t('branches.title')}</h2>
        {branches.length > 0 && newButton}
      </div>
      {branches.length === 0 ? (
        <EmptyState action={newButton}>{t('branches.empty')}</EmptyState>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>{t('branches.name')}</Th>
              <Th>{t('branches.city')}</Th>
              <Th num>{t('branches.invoicePrefix')}</Th>
              <Th num>{t('branches.invoiceNumberStart')}</Th>
              <Th>{t('branches.zatca')}</Th>
              <Th num>{t('branches.certExpiresAt')}</Th>
              <Th>{t('users.status')}</Th>
            </tr>
          </thead>
          <tbody>
            {branches.map((b) => (
              <tr key={b.id} className="hover:bg-paper/70">
                <Td>
                  <Link href={`/settings/branches/${b.id}`} className="font-medium hover:text-ledger hover:underline">
                    {localName(b, locale)}
                  </Link>
                </Td>
                <Td>{locale === 'ar' ? b.city : (b.cityEn ?? b.city)}</Td>
                <Td num>{b.invoicePrefix ?? <span className="text-st-pending">{t('branches.prefixMissing')}</span>}</Td>
                <Td num>{b.invoiceNumberStart}</Td>
                <Td>
                  {!b.zatca ? (
                    <Stamp tone="draft">{t('branches.notLinked')}</Stamp>
                  ) : b.zatca.step === 'ACTIVE' ? (
                    <Stamp tone="ok">{t('zatca.linked')}</Stamp>
                  ) : (
                    <Stamp tone="pending">{t('zatca.incomplete')}</Stamp>
                  )}
                </Td>
                <Td num>{formatDate(b.zatca?.certExpiresAt, locale)}</Td>
                <Td>
                  <Stamp tone={b.isActive ? 'ok' : 'draft'}>{t(b.isActive ? 'status.branchActive' : 'status.branchInactive')}</Stamp>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Sheet>
  );
}
