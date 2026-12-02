import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/ui';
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
      <PageHeader level="h2" title={t('new')} back={{ href: '/settings/users', label: t('title') }} />
      <UserForm options={options} />
    </>
  );
}
