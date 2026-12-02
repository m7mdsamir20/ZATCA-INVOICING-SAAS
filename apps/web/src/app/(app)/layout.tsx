import { COMPANY_NAV, PLATFORM_NAV, visibleNav } from '@zatca/shared';
import { getLocale, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { Shell } from '@/components/shell';
import { PageHeader } from '@/components/ui';
import { getMe } from '@/lib/api.server';
import { localName } from '@/lib/format';
import { ChangePasswordForm } from './account/change-password-form';

/** Signed-in area. The session is verified by the API on every request (GET /auth/me). */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const [me, locale, t] = await Promise.all([getMe(), getLocale(), getTranslations('app')]);
  const context = me.company ? localName(me.company, locale) : t('platformName');
  const roleName = me.role ? localName(me.role, locale) : null;

  // The platform admin set this password (SECURITY.md M3): nothing else opens until the user picks
  // their own. The API refuses every other request too; this is just the screen for it.
  if (me.mustChangePassword) {
    const ta = await getTranslations('account');
    return (
      <Shell nav={[]} context={context} userName={me.name} roleName={roleName}>
        <PageHeader title={ta('mustChangeTitle')} />
        <p role="status" className="mb-5 max-w-2xl rounded-md border border-st-pending/40 bg-st-pending/10 px-4 py-3 text-sm leading-relaxed">
          {ta('mustChangeLead')}
        </p>
        <ChangePasswordForm reloadAfter />
      </Shell>
    );
  }

  const items = me.isPlatformAdmin ? [...PLATFORM_NAV] : visibleNav(COMPANY_NAV, me.permissions);
  const nav = items.map(({ key, href, icon, group }) => ({ key, href, icon, group }));

  return (
    <Shell
      nav={nav}
      context={context}
      userName={me.name}
      roleName={roleName}
    >
      {children}
    </Shell>
  );
}
