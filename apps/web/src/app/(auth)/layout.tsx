import { Check } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { LocaleSwitch } from '@/components/shell';

/**
 * Signed-out pages: split screen. The form sits on the reading-start side; the other side is a
 * ledger-green panel describing what the system does. No product name or logo by design.
 */
export default async function AuthLayout({ children }: { children: ReactNode }) {
  const t = await getTranslations('authPanel');
  const points = ['point1', 'point2', 'point3', 'point4'] as const;

  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="flex flex-col bg-paper">
        <div className="flex justify-end px-6 py-4">
          <LocaleSwitch />
        </div>
        <main className="flex flex-1 items-center justify-center px-6 pb-16">
          <div className="w-full max-w-sm">{children}</div>
        </main>
      </div>

      <aside className="ledger-panel relative hidden overflow-hidden bg-ledger text-white lg:flex lg:flex-col lg:justify-between lg:p-14">
        <div className="relative max-w-[30rem]">
          <p className="text-sm text-white/70">{t('kicker')}</p>
          <h2 className="mt-3 text-[2rem] font-semibold leading-[1.35]">{t('title')}</h2>
          <p className="mt-4 text-base leading-relaxed text-white/80">{t('lead')}</p>
        </div>

        <ul className="relative max-w-[30rem] space-y-4">
          {points.map((key) => (
            <li key={key} className="flex items-start gap-3">
              <span className="mt-1 grid size-5 shrink-0 place-items-center rounded-full border border-white/50">
                <Check className="size-3" aria-hidden />
              </span>
              <span className="leading-relaxed text-white/90">{t(key)}</span>
            </li>
          ))}
        </ul>

        <p className="relative text-xs text-white/60">{t('footer')}</p>
      </aside>
    </div>
  );
}
