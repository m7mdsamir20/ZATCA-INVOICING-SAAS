import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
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
      <div className="mb-4">
        <Link href="/settings/branches" className="text-xs text-muted hover:text-ledger">
          {t('title')}
        </Link>
        <h2 className="text-lg font-semibold">{t('new')}</h2>
      </div>
      <BranchForm />
    </>
  );
}
