import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/ui';
import { apiGet } from '@/lib/api.server';
import { localName } from '@/lib/format';
import { requireCompanyUser } from '@/lib/guards';
import type { Branch, ZatcaStatus } from '@/lib/types';
import { BranchForm } from '../branch-form';
import { ZatcaLink } from './zatca-link';

type Props = { params: Promise<{ id: string }> };

const load = async (params: Props['params']) => apiGet<Branch>(`/company/branches/${encodeURIComponent((await params).id)}`);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await requireCompanyUser('settings.manage');
  return { title: localName(await load(params), await getLocale()) };
}

export default async function BranchPage({ params }: Props) {
  await requireCompanyUser('settings.manage');
  const id = encodeURIComponent((await params).id);
  const [branch, zatca, t, locale] = await Promise.all([
    load(params),
    apiGet<ZatcaStatus>(`/company/branches/${id}/zatca`),
    getTranslations('branches'),
    getLocale(),
  ]);
  return (
    <>
      <PageHeader level="h2" title={localName(branch, locale)} back={{ href: '/settings/branches', label: t('title') }} />
      <BranchForm branch={branch} />
      <ZatcaLink branchId={branch.id} initial={zatca} />
    </>
  );
}
