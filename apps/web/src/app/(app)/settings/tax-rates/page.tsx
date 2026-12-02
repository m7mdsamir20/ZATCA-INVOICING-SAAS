import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { apiGet } from '@/lib/api.server';
import { requireCompanyUser } from '@/lib/guards';
import type { TaxRate } from '@/lib/types';
import { TaxRates } from './tax-rates';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('taxRates'))('title') };
}

export default async function TaxRatesPage() {
  await requireCompanyUser('settings.manage');
  const rates = await apiGet<TaxRate[]>('/company/tax-rates');
  return <TaxRates rates={rates} />;
}
