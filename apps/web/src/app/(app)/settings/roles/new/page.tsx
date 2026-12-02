import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/ui';
import { requireCompanyUser } from '@/lib/guards';
import { RoleForm } from '../role-form';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('roles'))('new') };
}

export default async function NewRolePage() {
  const me = await requireCompanyUser('users.manage');
  const t = await getTranslations('roles');
  return (
    <>
      <PageHeader level="h2" title={t('new')} back={{ href: '/settings/roles', label: t('title') }} />
      <RoleForm held={me.permissions} />
    </>
  );
}
