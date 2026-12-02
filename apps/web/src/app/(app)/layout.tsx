import { COMPANY_NAV, PLATFORM_NAV, visibleNav } from '@zatca/shared';
import { getLocale, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { Shell } from '@/components/shell';
import { getMe } from '@/lib/api.server';
import { localName } from '@/lib/format';

/** Signed-in area. The session is verified by the API on every request (GET /auth/me). */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const [me, locale, t] = await Promise.all([getMe(), getLocale(), getTranslations('app')]);
  const items = me.isPlatformAdmin ? [...PLATFORM_NAV] : visibleNav(COMPANY_NAV, me.permissions);
  const nav = items.map(({ key, href, icon, group }) => ({ key, href, icon, group }));

  return (
    <Shell
      nav={nav}
      context={me.company ? localName(me.company, locale) : t('platformName')}
      userName={me.name}
      roleName={me.role ? localName(me.role, locale) : null}
    >
      {children}
    </Shell>
  );
}
