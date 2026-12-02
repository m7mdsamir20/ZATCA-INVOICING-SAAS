import type { Metadata } from 'next';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { apiGet } from '@/lib/api.server';
import { localName } from '@/lib/format';
import { requireCompanyUser } from '@/lib/guards';
import type { Branch } from '@/lib/types';
import { BranchForm } from '../branch-form';

type Props = { params: Promise<{ id: string }> };

const load = async (params: Props['params']) => apiGet<Branch>(`/company/branches/${encodeURIComponent((await params).id)}`);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await requireCompanyUser('settings.manage');
  return { title: localName(await load(params), await getLocale()) };
}

export default async function BranchPage({ params }: Props) {
  await requireCompanyUser('settings.manage');
  const [branch, t, locale] = await Promise.all([load(params), getTranslations('branches'), getLocale()]);
  return (
    <>
      <div className="mb-4">
        <Link href="/settings/branches" className="text-xs text-muted hover:text-ledger">
          {t('title')}
        </Link>
        <h2 className="text-lg font-semibold">{localName(branch, locale)}</h2>
      </div>
      <BranchForm branch={branch} />
    </>
  );
}
