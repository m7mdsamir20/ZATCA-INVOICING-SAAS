import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/ui';
import { requireCompanyUser } from '@/lib/guards';
import { BranchForm } from '../branch-form';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('branches'))('new') };
}

export default async function NewBranchPage() {
  await requireCompanyUser('settings.manage');
  const t = await getTranslations('branches');
  return (
    <>
      <PageHeader level="h2" title={t('new')} back={{ href: '/settings/branches', label: t('title') }} />
      <BranchForm />
    </>
  );
}
