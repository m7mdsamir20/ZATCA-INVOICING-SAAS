import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { apiGet } from '@/lib/api.server';
import { localName } from '@/lib/format';
import { requireCompanyUser } from '@/lib/guards';
import type { RoleRow } from '@/lib/types';
import { RoleForm } from '../role-form';

type Props = { params: Promise<{ id: string }> };

/** There is no single-role endpoint; the list is small and already tenant-scoped by the API. */
async function load(params: Props['params']) {
  const { id } = await params;
  const role = (await apiGet<RoleRow[]>('/company/roles')).find((r) => r.id === id);
  if (!role || role.isSystem) notFound();
  return role;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await requireCompanyUser('users.manage');
  return { title: localName(await load(params), await getLocale()) };
}

export default async function RolePage({ params }: Props) {
  await requireCompanyUser('users.manage');
  const [role, t, locale] = await Promise.all([load(params), getTranslations('roles'), getLocale()]);
  return (
    <>
      <div className="mb-4">
        <Link href="/settings/roles" className="text-xs text-muted hover:text-ledger">
          {t('title')}
        </Link>
        <h2 className="text-lg font-semibold">{localName(role, locale)}</h2>
      </div>
      <RoleForm role={role} />
    </>
  );
}
