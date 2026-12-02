import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { apiGet } from '@/lib/api.server';
import { requireCompanyUser } from '@/lib/guards';
import type { BankAccount } from '@/lib/types';
import { BankAccounts } from './bank-accounts';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('bankAccounts'))('title') };
}

export default async function BankAccountsPage() {
  await requireCompanyUser('settings.manage');
  const accounts = await apiGet<BankAccount[]>('/company/bank-accounts');
  return <BankAccounts accounts={accounts} />;
}
