/** Response shapes of the API endpoints the web app reads (dates arrive as ISO strings). */

export type UserStatus = 'ACTIVE' | 'DISABLED';
export type TenantStatus = 'ACTIVE' | 'SUSPENDED';

export interface CompanyRow {
  id: string;
  nameAr: string;
  nameEn: string;
  vatNumber: string;
  status: TenantStatus;
  subscriptionStart: string | null;
  subscriptionEnd: string | null;
  createdAt: string;
  branchCount: number;
  userCount: number;
}

export interface CompanyDetail extends CompanyRow {
  crNumber: string;
  managers: { id: string; name: string; username: string; email: string | null; status: UserStatus; lastLoginAt: string | null }[];
}

export interface CompanyProfile {
  nameAr: string;
  nameEn: string;
  vatNumber: string;
  crNumber: string;
  otherId: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  city: string | null;
  cityEn: string | null;
  region: string | null;
  regionEn: string | null;
  district: string | null;
  street: string | null;
  streetEn: string | null;
  buildingNumber: string | null;
  postalCode: string | null;
  phase1StartDate: string | null;
  phase2StartDate: string | null;
  subscriptionStart: string | null;
  subscriptionEnd: string | null;
  /** null = no logo uploaded. */
  logoUpdatedAt: string | null;
}

export interface Branch {
  id: string;
  nameAr: string;
  nameEn: string;
  crNumber: string | null;
  city: string;
  cityEn: string | null;
  region: string | null;
  regionEn: string | null;
  district: string | null;
  street: string | null;
  streetEn: string | null;
  buildingNumber: string | null;
  postalCode: string | null;
  invoicePrefix: string | null;
  invoiceNumberStart: number;
  isActive: boolean;
  /** Only in the branches list: the link with ZATCA on the current environment. */
  zatca?: { step: ZatcaStep; certExpiresAt: string | null } | null;
}

export type ZatcaStep = 'CSID' | 'CHECKS' | 'PRODUCTION' | 'ACTIVE';

/** GET /company/branches/:id/zatca — never any key, token or secret. */
export interface ZatcaStatus {
  env: 'sandbox' | 'simulation' | 'production';
  step: ZatcaStep | null;
  invoiceType: '1100' | '1000' | '0100' | null;
  running: boolean;
  lastError: {
    step: ZatcaStep;
    /** ZATCA's HTTP status; 0 = not reachable, -1 = our own failure. */
    status: number;
    retry: boolean;
    messages: { code: string | null; message: string }[];
    document?: string;
  } | null;
  certSerial: string | null;
  certExpiresAt: string | null;
  linkedAt: string | null;
}

export interface NamedRef {
  id: string;
  nameAr: string;
  nameEn: string;
}

export interface RoleRow extends NamedRef {
  key: string | null;
  isSystem: boolean;
  permissions: string[];
  userCount: number;
}

export interface UserRow {
  id: string;
  name: string;
  username: string;
  email: string | null;
  phone: string | null;
  status: UserStatus;
  lastLoginAt: string | null;
  createdAt: string;
  role: (NamedRef & { key: string | null }) | null;
  branches: NamedRef[];
  /** False when the user has a permission or branch you lack: you may not edit them. */
  manageable: boolean;
}

export interface UserOptions {
  roles: (NamedRef & { key: string | null })[];
  branches: NamedRef[];
}

/** The company's single bank account. */
export interface BankAccount {
  bankName: string;
  accountName: string;
  iban: string;
  accountNumber: string | null;
  updatedAt: string;
}

export type TaxRateState = 'current' | 'scheduled' | 'past';

export interface TaxRate {
  id: string;
  /** Fixed two decimals, e.g. "15.00". */
  ratePercent: string;
  /** YYYY-MM-DD */
  effectiveFrom: string;
  createdAt: string;
  state: TaxRateState;
}

export type { Paged } from '@zatca/shared';

export type CustomerType = 'COMPANY' | 'INDIVIDUAL';

export interface CustomerRow {
  id: string;
  type: CustomerType;
  nameAr: string;
  nameEn: string;
  vatNumber: string | null;
  phone: string | null;
  city: string;
  cityEn: string | null;
  createdAt: string;
}

export interface Customer extends CustomerRow {
  crNumber: string | null;
  otherId: string | null;
  email: string | null;
  website: string | null;
  region: string | null;
  regionEn: string | null;
  district: string | null;
  street: string | null;
  streetEn: string | null;
  buildingNumber: string | null;
  postalCode: string | null;
  notes: string | null;
  projects: { id: string; name: string; _count: { purchaseOrders: number } }[];
}

export interface CustomerOption {
  id: string;
  nameAr: string;
  nameEn: string;
}

export interface ProjectRow {
  id: string;
  name: string;
  createdAt: string;
  customer: CustomerOption;
  _count: { purchaseOrders: number };
}

export interface ProjectOption {
  id: string;
  name: string;
  customer: CustomerOption;
}

export interface PurchaseOrderRow {
  id: string;
  number: string;
  createdAt: string;
  project: { id: string; name: string; customer: CustomerOption };
}
