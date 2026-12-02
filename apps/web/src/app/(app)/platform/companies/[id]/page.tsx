import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { Detail, PageHeader, Sheet, Stamp, Table, Td, Th } from '@/components/ui';
import { apiGet } from '@/lib/api.server';
import { formatDate, formatDateTime } from '@/lib/format';
import { requirePlatformAdmin } from '@/lib/guards';
import type { CompanyDetail } from '@/lib/types';
import { CompanyStatus } from '../company-status';
import { SetPasswordForm } from '@/components/set-password-form';
import { SubscriptionForm } from './company-actions';

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await requirePlatformAdmin();
  const company = await apiGet<CompanyDetail>(`/platform/companies/${encodeURIComponent((await params).id)}`);
  return { title: (await getLocale()) === 'ar' ? company.nameAr : company.nameEn };
}

export default async function CompanyPage({ params, searchParams }: Props) {
  await requirePlatformAdmin();
  const { id } = await params;
  const [company, t, locale, { created }] = await Promise.all([
    apiGet<CompanyDetail>(`/platform/companies/${encodeURIComponent(id)}`),
    getTranslations(),
    getLocale(),
    searchParams,
  ]);

  return (
    <>
      <PageHeader
        title={locale === 'ar' ? company.nameAr : company.nameEn}
        lead={locale === 'ar' ? company.nameEn : company.nameAr}
        back={{ href: '/platform/companies', label: t('companies.title') }}
        actions={<CompanyStatus status={company.status} subscriptionEnd={company.subscriptionEnd} />}
      />
      {created && (
        <p role="status" className="mb-4 rounded-md border border-st-ok/30 bg-sheet px-4 py-3 text-st-ok">
          {t('companies.created')}
        </p>
      )}

      <div className="space-y-5">
        <Sheet>
          <dl className="grid gap-5 px-5 py-5 sm:grid-cols-2 lg:grid-cols-4">
            <Detail label={t('companies.vatNumber')}>
              <span dir="ltr" className="num">{company.vatNumber}</span>
            </Detail>
            <Detail label={t('companies.crNumber')}>
              <span dir="ltr" className="num">{company.crNumber}</span>
            </Detail>
            <Detail label={t('companies.branches')}>{company.branchCount}</Detail>
            <Detail label={t('companies.users')}>{company.userCount}</Detail>
            <Detail label={t('companies.createdAt')}>{formatDate(company.createdAt, locale)}</Detail>
          </dl>
        </Sheet>

        <Sheet>
          <h2 className="border-b border-rule px-5 py-3 text-base font-semibold">{t('companies.managers')}</h2>
          <Table>
            <thead>
              <tr>
                <Th>{t('users.name')}</Th>
                <Th>{t('users.username')}</Th>
                <Th>{t('users.email')}</Th>
                <Th>{t('users.status')}</Th>
                <Th num>{t('users.lastLogin')}</Th>
              </tr>
            </thead>
            <tbody>
              {company.managers.map((m) => (
                <tr key={m.id}>
                  <Td className="font-medium">{m.name}</Td>
                  <Td>
                    <span dir="ltr">{m.username}</span>
                  </Td>
                  <Td>{m.email ? <span dir="ltr">{m.email}</span> : t('common.none')}</Td>
                  <Td>
                    <Stamp tone={m.status === 'ACTIVE' ? 'ok' : 'bad'}>{t(`status.${m.status}`)}</Stamp>
                  </Td>
                  <Td num>{m.lastLoginAt ? formatDateTime(m.lastLoginAt, locale) : t('common.never')}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Sheet>

        {company.managers.map((m) => (
          <SetPasswordForm
            key={m.id}
            endpoint={`/platform/companies/${company.id}/managers/${m.id}/password`}
            title={t('password.setTitleFor', { name: m.name })}
          />
        ))}

        <Sheet>
          <SubscriptionForm
            companyId={company.id}
            status={company.status}
            subscriptionStart={company.subscriptionStart}
            subscriptionEnd={company.subscriptionEnd}
          />
        </Sheet>
      </div>
    </>
  );
}
