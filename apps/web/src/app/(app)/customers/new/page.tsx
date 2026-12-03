import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/ui';
import { requireCompanyUser } from '@/lib/guards';
import { CustomerForm } from '../customer-form';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('customers'))('new') };
}

export default async function NewCustomerPage() {
  await requireCompanyUser('masterdata.manage');
  const t = await getTranslations('customers');
  return (
    <>
      <PageHeader title={t('new')} back={{ href: '/customers', label: t('title') }} />
      <CustomerForm />
    </>
  );
}
