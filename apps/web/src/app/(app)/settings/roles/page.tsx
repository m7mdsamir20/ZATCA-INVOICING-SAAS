import { Lock, Plus } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { LinkButton, Sheet, Table, Td, Th } from '@/components/ui';
import { apiGet } from '@/lib/api.server';
import { localName } from '@/lib/format';
import { requireCompanyUser } from '@/lib/guards';
import type { RoleRow } from '@/lib/types';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('roles'))('title') };
}

export default async function RolesPage() {
  await requireCompanyUser('users.manage');
  const [roles, t, locale] = await Promise.all([apiGet<RoleRow[]>('/company/roles'), getTranslations(), getLocale()]);
  const separator = locale === 'ar' ? '، ' : ', ';
  return (
    <Sheet>
      <div className="flex items-center justify-between gap-3 border-b border-rule px-5 py-3">
        <h2 className="text-base font-semibold">{t('roles.title')}</h2>
        <LinkButton href="/settings/roles/new">
          <Plus className="size-4" aria-hidden />
          {t('roles.new')}
        </LinkButton>
      </div>
      <Table>
        <thead>
          <tr>
            <Th>{t('roles.name')}</Th>
            <Th>{t('roles.permissions')}</Th>
            <Th className="text-center">{t('roles.users')}</Th>
          </tr>
        </thead>
        <tbody>
          {roles.map((r) => (
            <tr key={r.id} className="hover:bg-paper/70">
              <Td>
                {r.isSystem ? (
                  <span className="inline-flex items-center gap-1.5 font-medium" title={t('roles.systemHint')}>
                    {localName(r, locale)}
                    <Lock className="size-3.5 text-muted" aria-label={t('roles.system')} />
                  </span>
                ) : (
                  <Link href={`/settings/roles/${r.id}`} className="font-medium hover:text-ledger hover:underline">
                    {localName(r, locale)}
                  </Link>
                )}
              </Td>
              <Td className="max-w-[36rem] text-xs text-muted">{r.permissions.map((p) => t(`permissions.${p}`)).join(separator)}</Td>
              <Td className="text-center">{r.userCount}</Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </Sheet>
  );
}
