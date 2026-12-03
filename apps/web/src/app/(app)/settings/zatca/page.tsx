import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { apiGet } from '@/lib/api.server';
import { requireCompanyUser } from '@/lib/guards';
import type { ZatcaStatus } from '@/lib/types';
import { ZatcaLink } from './zatca-link';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('settings'))('tabs.zatca') };
}

/** The company's link with ZATCA (one e-invoicing unit per company). */
export default async function ZatcaSettingsPage() {
  await requireCompanyUser('settings.manage');
  const status = await apiGet<ZatcaStatus>('/company/zatca');
  return <ZatcaLink initial={status} />;
}
