/**
 * Company-level permissions. The list mirrors the role table approved in docs/UI_PLAN.md §3.9.
 * Adding a permission is a product decision — do not add one without the user's approval.
 */
export const PERMISSIONS = [
  'documents.view', // view invoices and credit/debit notes
  'documents.manage', // create / edit documents before approval
  'documents.approve', // approve = submit to ZATCA automatically
  'documents.delete', // delete any document still under review
  'documents.deleteOwn', // delete own documents still under review
  'receipts.manage', // payment receipts
  'masterdata.manage', // customers, projects, purchase orders
  'reports.view',
  'settings.manage', // company data, invoice numbering, ZATCA onboarding, bank, VAT rates
  'users.manage', // users and roles
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export function isPermission(value: string): value is Permission {
  return (PERMISSIONS as readonly string[]).includes(value);
}

/** Key of the built-in company-manager role: always has every permission and cannot be edited. */
export const OWNER_ROLE_KEY = 'owner';

export interface RolePreset {
  key: string;
  nameAr: string;
  nameEn: string;
  permissions: readonly Permission[];
}

/** Ready-made roles created for every new company. The manager can edit them or add new roles. */
export const ROLE_PRESETS: readonly RolePreset[] = [
  {
    key: OWNER_ROLE_KEY,
    nameAr: 'مدير الشركة',
    nameEn: 'Company manager',
    permissions: PERMISSIONS,
  },
  {
    key: 'reviewer',
    nameAr: 'مراجع / محاسب',
    nameEn: 'Reviewer / Accountant',
    permissions: [
      'documents.view',
      'documents.manage',
      'documents.approve',
      'documents.delete',
      'receipts.manage',
      'masterdata.manage',
      'reports.view',
    ],
  },
  {
    key: 'data_entry',
    nameAr: 'موظف إدخال',
    nameEn: 'Data entry',
    permissions: ['documents.view', 'documents.manage', 'documents.deleteOwn', 'masterdata.manage'],
  },
  {
    key: 'collector',
    nameAr: 'محصّل',
    nameEn: 'Collector',
    permissions: ['documents.view', 'receipts.manage', 'reports.view'],
  },
  {
    key: 'viewer',
    nameAr: 'مشاهد',
    nameEn: 'Viewer',
    permissions: ['documents.view', 'reports.view'],
  },
];
