import { getTranslations } from 'next-intl/server';
import { Stamp } from '@/components/ui';
import type { TenantStatus } from '@/lib/types';

export async function CompanyStatus({ status, subscriptionEnd }: { status: TenantStatus; subscriptionEnd: string | null }) {
  const t = await getTranslations('companies');
  if (status === 'SUSPENDED') return <Stamp tone="bad">{t('statusSuspended')}</Stamp>;
  const expired = subscriptionEnd !== null && subscriptionEnd.slice(0, 10) < new Date().toISOString().slice(0, 10);
  if (expired) return <Stamp tone="pending">{t('expired')}</Stamp>;
  return <Stamp tone="ok">{t('statusActive')}</Stamp>;
}
