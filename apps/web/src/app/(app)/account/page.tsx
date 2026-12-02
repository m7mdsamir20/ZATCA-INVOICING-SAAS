import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { Detail, PageHeader, Sheet } from '@/components/ui';
import { getMe } from '@/lib/api.server';
import { localName } from '@/lib/format';
import { ChangePasswordForm } from './change-password-form';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('account'))('title') };
}

/** Every signed-in user (platform admin or company user) sees their details and changes their password. */
export default async function AccountPage() {
  const [me, t, locale] = await Promise.all([getMe(), getTranslations(), getLocale()]);
  const role = me.isPlatformAdmin ? t('account.platformRole') : me.role ? localName(me.role, locale) : t('common.none');

  return (
    <>
      <PageHeader title={t('account.title')} />
      <div className="space-y-5">
        <Sheet>
          <h2 className="border-b border-rule px-5 py-3 text-base font-semibold">{t('account.details')}</h2>
          <dl className="grid gap-5 px-5 py-5 sm:grid-cols-2 lg:grid-cols-4">
            <Detail label={t('users.name')}>{me.name}</Detail>
            <Detail label={t('users.username')}>
              <span dir="ltr">{me.username}</span>
            </Detail>
            <Detail label={t('users.email')}>{me.email ? <span dir="ltr">{me.email}</span> : t('common.none')}</Detail>
            <Detail label={t('users.role')}>{role}</Detail>
          </dl>
        </Sheet>
        <ChangePasswordForm />
      </div>
    </>
  );
}
