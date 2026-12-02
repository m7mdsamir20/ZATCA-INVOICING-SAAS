import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { PageHeader, Sheet } from '@/components/ui';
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
  const me = await requireCompanyUser('users.manage');
  const [role, t, te, locale] = await Promise.all([load(params), getTranslations('roles'), getTranslations('errors'), getLocale()]);
  // Same rule as the API: your own role, or one with a permission you lack, is read-only for you.
  const locked =
    role.id === me.role?.id ? 'role.own' : role.permissions.some((p) => !(me.permissions as readonly string[]).includes(p)) ? 'role.beyondOwn' : null;
  return (
    <>
      <PageHeader level="h2" title={localName(role, locale)} back={{ href: '/settings/roles', label: t('title') }} />
      {locked ? (
        <Sheet>
          <p className="px-5 py-4 text-sm text-muted">{te(locked)}</p>
        </Sheet>
      ) : (
        <RoleForm role={role} held={me.permissions} />
      )}
    </>
  );
}
