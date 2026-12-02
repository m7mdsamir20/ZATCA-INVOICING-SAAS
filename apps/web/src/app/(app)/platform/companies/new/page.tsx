import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/ui';
import { requirePlatformAdmin } from '@/lib/guards';
import { NewCompanyForm } from './new-company-form';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('companies'))('new') };
}

export default async function NewCompanyPage() {
  await requirePlatformAdmin();
  const t = await getTranslations();
  return (
    <>
      <PageHeader title={t('companies.new')} back={{ href: '/platform/companies', label: t('companies.title') }} />
      <NewCompanyForm />
    </>
  );
}
