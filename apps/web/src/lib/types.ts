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
  invoiceNumberStart: number;
  isActive: boolean;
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
