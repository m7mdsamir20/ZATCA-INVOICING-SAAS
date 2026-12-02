import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { SetPasswordForm } from './set-password-form';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('auth'))('setTitle'), referrer: 'no-referrer' };
}

export default async function SetPasswordPage() {
  const t = await getTranslations('auth');
  return (
    <>
      <h1 className="text-xl font-semibold">{t('setTitle')}</h1>
      <p className="mb-6 mt-1 text-muted">{t('setLead')}</p>
      <SetPasswordForm />
    </>
  );
}
