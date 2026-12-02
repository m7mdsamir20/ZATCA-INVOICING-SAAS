import { Plus } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { LinkButton, Sheet, Stamp, Table, Td, Th } from '@/components/ui';
import { apiGet } from '@/lib/api.server';
import { formatDateTime, localName } from '@/lib/format';
import { requireCompanyUser } from '@/lib/guards';
import type { UserRow } from '@/lib/types';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('users'))('title') };
}

const userTone = (status: UserRow['status']) => (status === 'ACTIVE' ? 'ok' : 'bad');

export default async function UsersPage() {
  const me = await requireCompanyUser('users.manage');
  const [users, t, locale] = await Promise.all([apiGet<UserRow[]>('/company/users'), getTranslations(), getLocale()]);

  return (
    <Sheet>
      <div className="flex items-center justify-between gap-3 border-b border-rule px-5 py-3">
        <h2 className="text-base font-semibold">{t('users.title')}</h2>
        <LinkButton href="/settings/users/new">
          <Plus className="size-4" aria-hidden />
          {t('users.new')}
        </LinkButton>
      </div>
      <Table>
        <thead>
          <tr>
            <Th>{t('users.name')}</Th>
            <Th>{t('users.username')}</Th>
            <Th>{t('users.role')}</Th>
            <Th>{t('users.branches')}</Th>
            <Th>{t('users.status')}</Th>
            <Th num>{t('users.lastLogin')}</Th>
          </tr>
        </thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id} className="hover:bg-paper/70">
              <Td>
                <Link href={`/settings/users/${u.id}`} className="font-medium hover:text-ledger hover:underline">
                  {u.name}
                </Link>
                {u.id === me.id && <span className="ms-2 text-xs text-muted">({t('users.you')})</span>}
                {u.email && (
                  <div className="text-xs text-muted" dir="ltr">
                    {u.email}
                  </div>
                )}
              </Td>
              <Td>
                <span dir="ltr">{u.username}</span>
              </Td>
              <Td>{u.role ? localName(u.role, locale) : t('common.none')}</Td>
              <Td className="max-w-[16rem] text-xs">
                {u.role?.key === 'owner' ? t('shell.allBranches') : u.branches.map((b) => localName(b, locale)).join('، ') || t('common.none')}
              </Td>
              <Td>
                <Stamp tone={userTone(u.status)}>{t(`status.${u.status}`)}</Stamp>
              </Td>
              <Td num className="text-xs">{u.lastLoginAt ? formatDateTime(u.lastLoginAt, locale) : t('common.never')}</Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </Sheet>
  );
}
