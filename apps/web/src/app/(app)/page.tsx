import { Building2, GitBranch, UserPlus } from 'lucide-react';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { PageHeader, Sheet } from '@/components/ui';
import { requireCompanyUser } from '@/lib/guards';

/**
 * Company home. The invoice summary cards (UI_PLAN §3.1) arrive with the invoices milestone;
 * until then managers get the setup steps they can already do.
 */
export default async function HomePage() {
  const me = await requireCompanyUser();
  const t = await getTranslations('home');
  const can = (p: string) => me.permissions.includes(p as never);

  const steps = [
    can('settings.manage') && { href: '/settings/company', icon: Building2, label: t('setupProfile') },
    can('settings.manage') && { href: '/settings/branches', icon: GitBranch, label: t('setupBranches') },
    can('users.manage') && { href: '/settings/users', icon: UserPlus, label: t('setupUsers') },
  ].filter(Boolean) as { href: string; icon: typeof Building2; label: string }[];

  return (
    <>
      <PageHeader title={t('greeting', { name: me.name })} lead={t('lead')} />
      {steps.length > 0 && (
        <Sheet>
          <h2 className="border-b border-rule px-5 py-3 text-base font-semibold">{t('setupTitle')}</h2>
          <ul>
            {steps.map(({ href, icon: Icon, label }) => (
              <li key={href} className="border-b border-rule last:border-b-0">
                <Link href={href} className="flex items-center gap-3 px-5 py-3.5 hover:bg-paper">
                  <Icon className="size-4 text-ledger" aria-hidden />
                  <span>{label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Sheet>
      )}
    </>
  );
}
