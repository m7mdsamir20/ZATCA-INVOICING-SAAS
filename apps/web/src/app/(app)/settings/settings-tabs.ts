import type { Permission } from '@zatca/shared';

/** Settings tabs (UI_PLAN §3.9); each tab shows only to users holding its permission. */
export const SETTINGS_TABS: { key: string; href: string; permission: Permission }[] = [
  { key: 'company', href: '/settings/company', permission: 'settings.manage' },
  { key: 'branches', href: '/settings/branches', permission: 'settings.manage' },
  { key: 'bankAccounts', href: '/settings/bank-accounts', permission: 'settings.manage' },
  { key: 'taxRates', href: '/settings/tax-rates', permission: 'settings.manage' },
  { key: 'users', href: '/settings/users', permission: 'users.manage' },
  { key: 'roles', href: '/settings/roles', permission: 'users.manage' },
];
