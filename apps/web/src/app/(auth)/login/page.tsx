import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { LoginForm } from './login-form';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('auth'))('loginTitle') };
}

export default async function LoginPage() {
  const t = await getTranslations('auth');
  return (
    <>
      <h1 className="text-xl font-semibold">{t('loginTitle')}</h1>
      <p className="mb-6 mt-1 text-muted">{t('loginLead')}</p>
      <LoginForm />
      <p className="mt-6 text-xs leading-relaxed text-muted">{t('forgot')}</p>
    </>
  );
}
