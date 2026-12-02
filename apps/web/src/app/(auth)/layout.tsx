import { getLocale, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { dirOf } from '@/i18n/locales';
import { LocaleSwitch } from '@/components/shell';

/**
 * Signed-out pages: split screen with the form on the left and a short welcome panel on the
 * right — in both languages (user's choice), so the outer grid is pinned to LTR and each side
 * restores the page direction for its own text. No product name or logo by design.
 */
export default async function AuthLayout({ children }: { children: ReactNode }) {
  const [t, locale] = await Promise.all([getTranslations('authPanel'), getLocale()]);
  const dir = dirOf(locale);

  return (
    <div dir="ltr" className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <div dir={dir} className="flex flex-col bg-paper">
        <div className="flex justify-end px-6 py-4">
          <LocaleSwitch />
        </div>
        <main className="flex flex-1 items-center justify-center px-6 pb-16">
          <div className="w-full max-w-sm">{children}</div>
        </main>
      </div>

      <aside dir={dir} className="welcome-panel relative hidden overflow-hidden text-white lg:flex lg:items-center lg:p-16">
        <div className="relative max-w-[28rem]">
          <h2 className="text-[2.6rem] font-semibold leading-tight">{t('title')}</h2>
          <p className="mt-5 text-lg leading-relaxed text-white/80">{t('lead')}</p>
        </div>
      </aside>
    </div>
  );
}
