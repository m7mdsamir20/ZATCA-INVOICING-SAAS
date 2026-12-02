import { redirect } from 'next/navigation';
import { requireCompanyUser } from '@/lib/guards';
import { SETTINGS_TABS } from './settings-tabs';

/** /settings opens the first tab the user may see. */
export default async function SettingsIndex() {
  const me = await requireCompanyUser('settings.manage', 'users.manage');
  const first = SETTINGS_TABS.find((tab) => me.permissions.includes(tab.permission));
  redirect(first?.href ?? '/');
}
