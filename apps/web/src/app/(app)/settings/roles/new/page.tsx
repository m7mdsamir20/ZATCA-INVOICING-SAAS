import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { requireCompanyUser } from '@/lib/guards';
import { RoleForm } from '../role-form';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('roles'))('new') };
}

export default async function NewRolePage() {
  await requireCompanyUser('users.manage');
  const t = await getTranslations('roles');
  return (
    <>
      <div className="mb-4">
        <Link href="/settings/roles" className="text-xs text-muted hover:text-ledger">
          {t('title')}
        </Link>
        <h2 className="text-lg font-semibold">{t('new')}</h2>
      </div>
      <RoleForm />
    </>
  );
}
