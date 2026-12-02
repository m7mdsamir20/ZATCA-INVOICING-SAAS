import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { PageHeader } from '@/components/ui';
import { requireCompanyUser } from '@/lib/guards';
import { SETTINGS_TABS } from './settings-tabs';
import { SettingsTabs } from './tabs';


export default async function SettingsLayout({ children }: { children: ReactNode }) {
  const me = await requireCompanyUser('settings.manage', 'users.manage');
  const t = await getTranslations('settings');
  const tabs = SETTINGS_TABS.filter((tab) => me.permissions.includes(tab.permission)).map((tab) => ({
    href: tab.href,
    label: t(`tabs.${tab.key}`),
  }));
  return (
    <>
      <PageHeader title={t('title')} />
      <SettingsTabs tabs={tabs} />
      {children}
    </>
  );
}
