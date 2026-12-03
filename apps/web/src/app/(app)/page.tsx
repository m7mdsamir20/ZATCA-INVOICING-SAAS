import { Building2, Link2, ShieldAlert, UserPlus } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { cx, PageHeader, Sheet } from '@/components/ui';
import { apiGet } from '@/lib/api.server';
import { formatDate, formatMoney } from '@/lib/format';
import { requireCompanyUser } from '@/lib/guards';
import type { HomeSummary } from '@/lib/types';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('nav'))('home') };
}

/**
 * Company home (docs/UI_PLAN.md §3.1): the invoice cards, each opening the invoices table with its
 * filter, and a warning when the ZATCA certificate ends within 30 days. Managers also get the setup
 * steps.
 */
export default async function HomePage() {
  const me = await requireCompanyUser();
  const [t, locale, home] = await Promise.all([getTranslations('home'), getLocale(), apiGet<HomeSummary>('/home')]);
  const can = (p: string) => me.permissions.includes(p as never);

  const steps = [
    can('settings.manage') && { href: '/settings/company', icon: Building2, label: t('setupProfile') },
    can('settings.manage') && { href: '/settings/zatca', icon: Link2, label: t('setupZatca') },
    can('users.manage') && { href: '/settings/users', icon: UserPlus, label: t('setupUsers') },
  ].filter(Boolean) as { href: string; icon: typeof Building2; label: string }[];

  const cert = home.certificate;
  const cards = home.cards;

  return (
    <>
      <PageHeader title={t('greeting', { name: me.name })} />

      {cert && (
        <div role="alert" className={cx('mb-5 flex flex-wrap items-center gap-3 rounded-lg border px-5 py-3.5 text-sm', cert.expired ? 'border-st-bad/40 bg-st-bad/5 text-st-bad' : 'border-st-pending/40 bg-st-pending/5 text-st-pending')}>
          <ShieldAlert className="size-5 shrink-0" aria-hidden />
          <p className="flex-1">
            {cert.expired ? t('certExpired', { date: formatDate(cert.expiresAt, locale) }) : t('certExpiring', { days: cert.daysLeft, date: formatDate(cert.expiresAt, locale) })}
          </p>
          {can('settings.manage') && (
            <Link href="/settings/zatca" className="font-semibold underline-offset-2 hover:underline">
              {t('certAction')}
            </Link>
          )}
        </div>
      )}

      {cards && (
        <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Card href="/invoices?tab=review" label={t('cards.review')} value={cards.review} hint={t('cards.reviewHint')} />
          <Card href="/invoices?tab=rejected" label={t('cards.rejected')} value={cards.rejected} hint={t('cards.rejectedHint')} tone={cards.rejected > 0 ? 'bad' : undefined} />
          <Card href="/invoices?tab=pending&profile=SIMPLIFIED" label={t('cards.unreported')} value={cards.unreported} hint={t('cards.unreportedHint')} tone={cards.unreported > 0 ? 'pending' : undefined} />
          <Link
            href={`/reports?from=${cards.month.from}&to=${cards.month.to}`}
            className="group flex flex-col rounded-lg border border-rule bg-sheet px-5 py-4 hover:border-ledger/50 hover:bg-ledger-tint/40"
          >
            <span className="text-sm text-muted">{t('cards.month')}</span>
            <span className="num mt-2 text-2xl font-semibold text-ink">{formatMoney(cards.month.taxInclusive)}</span>
            <span className="mt-1 text-xs text-muted">
              {t('cards.monthBefore')} <span className="num">{formatMoney(cards.month.taxExclusive)}</span> · {t('cards.monthCount', { count: cards.month.count })}
            </span>
          </Link>
        </div>
      )}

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

function Card({ href, label, value, hint, tone }: { href: string; label: string; value: number; hint: string; tone?: 'bad' | 'pending' | undefined }) {
  return (
    <Link href={href} className="group flex flex-col rounded-lg border border-rule bg-sheet px-5 py-4 hover:border-ledger/50 hover:bg-ledger-tint/40">
      <span className="text-sm text-muted">{label}</span>
      <span className={cx('num mt-2 text-2xl font-semibold', tone === 'bad' ? 'text-st-bad' : tone === 'pending' ? 'text-st-pending' : 'text-ink')}>{value}</span>
      <span className="mt-1 text-xs text-muted">{hint}</span>
    </Link>
  );
}
