import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { apiGet } from '@/lib/api.server';
import { requireCompanyUser } from '@/lib/guards';
import type { CompanyProfile } from '@/lib/types';
import { NumberingForm } from './numbering-form';
import { ProfileForm } from './profile-form';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('settings'))('tabs.company') };
}

export default async function CompanySettingsPage() {
  await requireCompanyUser('settings.manage');
  const profile = await apiGet<CompanyProfile>('/company/profile');
  return (
    <>
      <ProfileForm profile={profile} />
      <NumberingForm profile={profile} />
    </>
  );
}
