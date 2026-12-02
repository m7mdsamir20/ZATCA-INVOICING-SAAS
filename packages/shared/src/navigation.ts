import type { Permission } from './permissions.js';

/**
 * The approved sidebar (docs/UI_PLAN.md §1). One entry per entity — never a separate link for a form.
 * `anyOf`: the item shows when the user holds at least one of these permissions (empty = everyone).
 */
export interface NavItem {
  key: string;
  href: string;
  icon: string;
  anyOf: readonly Permission[];
  group?: 'masterdata';
}

export const COMPANY_NAV: readonly NavItem[] = [
  { key: 'home', href: '/', icon: 'home', anyOf: [] },
  { key: 'invoices', href: '/invoices', icon: 'invoice', anyOf: ['documents.view'] },
  { key: 'notes', href: '/notes', icon: 'notes', anyOf: ['documents.view'] },
  { key: 'receipts', href: '/receipts', icon: 'receipt', anyOf: ['receipts.manage'] },
  { key: 'customers', href: '/customers', icon: 'customers', anyOf: ['masterdata.manage'], group: 'masterdata' },
  { key: 'projects', href: '/projects', icon: 'projects', anyOf: ['masterdata.manage'], group: 'masterdata' },
  { key: 'purchaseOrders', href: '/purchase-orders', icon: 'po', anyOf: ['masterdata.manage'], group: 'masterdata' },
  { key: 'reports', href: '/reports', icon: 'reports', anyOf: ['reports.view'] },
  { key: 'settings', href: '/settings', icon: 'settings', anyOf: ['settings.manage', 'users.manage'] },
  { key: 'support', href: '/support', icon: 'support', anyOf: [] },
];

export const PLATFORM_NAV: readonly NavItem[] = [
  { key: 'companies', href: '/platform/companies', icon: 'companies', anyOf: [] },
  { key: 'tickets', href: '/platform/tickets', icon: 'support', anyOf: [] },
];

export function visibleNav(items: readonly NavItem[], granted: readonly Permission[]): NavItem[] {
  return items.filter((item) => item.anyOf.length === 0 || item.anyOf.some((p) => granted.includes(p)));
}
