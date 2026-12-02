import { Hammer } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { requireCompanyUser, requirePlatformAdmin } from '@/lib/guards';
import { PageHeader, Sheet } from './ui';

/** Placeholder for approved screens that belong to a later milestone. */
export async function ComingSoon({ navKey }: { navKey: string }) {
  await (navKey === 'tickets' ? requirePlatformAdmin() : requireCompanyUser());
  const t = await getTranslations();
  return (
    <>
      <PageHeader title={t(`nav.${navKey}`)} />
      <Sheet className="flex flex-col items-center gap-3 px-6 py-16 text-center">
        <Hammer className="size-6 text-muted" aria-hidden />
        <h2 className="text-base font-semibold">{t('comingSoon.title')}</h2>
        <p className="max-w-[46ch] text-muted">{t('comingSoon.body')}</p>
      </Sheet>
    </>
  );
}
