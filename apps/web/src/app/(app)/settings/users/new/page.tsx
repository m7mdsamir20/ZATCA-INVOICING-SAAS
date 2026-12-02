import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { apiGet } from '@/lib/api.server';
import { requireCompanyUser } from '@/lib/guards';
import type { UserOptions } from '@/lib/types';
import { UserForm } from '../user-form';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('users'))('new') };
}

export default async function NewUserPage() {
  await requireCompanyUser('users.manage');
  const [options, t] = await Promise.all([apiGet<UserOptions>('/company/users/options'), getTranslations('users')]);
  return (
    <>
      <div className="mb-4">
        <Link href="/settings/users" className="text-xs text-muted hover:text-ledger">
          {t('title')}
        </Link>
        <h2 className="text-lg font-semibold">{t('new')}</h2>
      </div>
      <UserForm options={options} />
    </>
  );
}
