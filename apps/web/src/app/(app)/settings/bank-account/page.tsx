import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { apiGet } from '@/lib/api.server';
import { requireCompanyUser } from '@/lib/guards';
import type { BankAccount } from '@/lib/types';
import { BankAccountCard } from './bank-account';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('bankAccount'))('title') };
}

export default async function BankAccountPage() {
  await requireCompanyUser('settings.manage');
  const account = await apiGet<BankAccount | null>('/company/bank-account');
  return <BankAccountCard account={account} />;
}
