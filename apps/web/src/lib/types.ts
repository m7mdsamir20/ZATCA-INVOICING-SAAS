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
  /** The invoice code (INV-000154) and first number, set by the company manager. */
  invoicePrefix: string | null;
  invoiceNumberStart: number;
  /** True once a document was issued: the code and first number can no longer change. */
  numberingLocked: boolean;
  subscriptionStart: string | null;
  subscriptionEnd: string | null;
  /** null = no logo uploaded. */
  logoUpdatedAt: string | null;
}

export type ZatcaStep = 'CSID' | 'CHECKS' | 'PRODUCTION' | 'ACTIVE';

/** GET /company/zatca — never any key, token or secret. */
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
  /** False when the user has a permission you lack: you may not edit them. */
  manageable: boolean;
}

export interface UserOptions {
  roles: (NamedRef & { key: string | null })[];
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

export interface CustomerListRow extends CustomerRow {
  /** Accepted invoices + debit notes − credit notes − receipts; null without documents.view. */
  balance: string | null;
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

export type DocumentKind = 'INVOICE' | 'CREDIT' | 'DEBIT';
export type DocumentProfile = 'STANDARD' | 'SIMPLIFIED';
export type DocumentStatus = 'DRAFT' | 'ISSUED' | 'CLEARED' | 'REPORTED' | 'REJECTED';
export type PaymentMethod = 'CASH' | 'CREDIT' | 'BANK_TRANSFER' | 'CARD' | 'OTHER';
export type CreditNoteType = 'RETURN' | 'DISCOUNT' | 'PRICE' | 'CANCEL';

export interface DocumentRow {
  id: string;
  kind: DocumentKind;
  profile: DocumentProfile;
  status: DocumentStatus;
  number: string | null;
  supplyDate: string;
  issueDate: string | null;
  noteType: CreditNoteType | null;
  reason: string | null;
  taxExclusive: string;
  taxTotal: string;
  taxInclusive: string;
  withWarnings: boolean;
  createdAt: string;
  customer: { id: string; nameAr: string; nameEn: string } | null;
  original: { id: string; number: string | null } | null;
  /** Valid invoices only: paid by receipts and still due. */
  payment: { paid: string; due: string } | null;
}

export interface DocumentPage {
  items: DocumentRow[];
  total: number;
  page: number;
  pageSize: number;
  counts: { review: number; pending: number; rejected: number };
}

export interface DocumentLine {
  id: string;
  position: number;
  description: string;
  quantity: string;
  unitPrice: string;
  net: string;
  vat: string;
  total: string;
}

export interface ZatcaMessageRow {
  code: string | null;
  message: string;
}

export interface CreditBalance {
  total: string;
  credited: string;
  debited: string;
  available: string;
}

export interface DocumentDetail {
  id: string;
  kind: DocumentKind;
  profile: DocumentProfile;
  status: DocumentStatus;
  number: string | null;
  customerId: string | null;
  projectId: string | null;
  purchaseOrderId: string | null;
  originalId: string | null;
  noteType: CreditNoteType | null;
  reason: string | null;
  supplyDate: string;
  dueDate: string;
  paymentMethod: PaymentMethod;
  vatRate: string;
  discount: string;
  lineExtension: string;
  taxExclusive: string;
  taxTotal: string;
  taxInclusive: string;
  issuedAt: string | null;
  issueDate: string | null;
  issueTime: string | null;
  uuid: string | null;
  icv: string | null;
  invoiceHash: string | null;
  qr: string | null;
  attempts: number;
  nextAttemptAt: string | null;
  zatcaStatus: number | null;
  zatcaWarnings: ZatcaMessageRow[] | null;
  zatcaErrors: ZatcaMessageRow[] | null;
  decidedAt: string | null;
  createdById: string | null;
  createdAt: string;
  lines: DocumentLine[];
  customer: { id: string; type: CustomerType; nameAr: string; nameEn: string; vatNumber: string | null } | null;
  project: { id: string; name: string } | null;
  purchaseOrder: { id: string; number: string } | null;
  original: { id: string; number: string | null; issueDate: string | null; taxInclusive: string } | null;
  notes: { id: string; kind: DocumentKind; number: string | null; status: DocumentStatus; noteType: CreditNoteType | null; taxInclusive: string; createdAt: string }[];
  createdBy: string | null;
  approvedBy: string | null;
  events: { action: string; at: string; by: string | null }[];
  balance: CreditBalance | null;
  payment: { total: string; paid: string; due: string } | null;
}

export interface DocumentTotals {
  vatRate: string;
  discount: string;
  lineExtension: string;
  taxExclusive: string;
  taxTotal: string;
  taxInclusive: string;
  lines: { net: string; vat: string; total: string }[];
}

/** GET /documents/options/issuer: whether the company can issue, and which invoice types. */
export interface IssuerOption {
  invoicePrefix: string | null;
  linked: boolean;
  invoiceType: string | null;
}

export interface InvoiceOption {
  id: string;
  number: string | null;
  taxInclusive: string;
  issueDate: string | null;
  customer: { nameAr: string; nameEn: string } | null;
}

export type ReceiptMethod = 'CASH' | 'BANK_TRANSFER' | 'CARD' | 'OTHER';

export interface ReceiptRow {
  id: string;
  number: string;
  date: string;
  amount: string;
  paymentMethod: ReceiptMethod;
  bankName: string | null;
  description: string;
  createdAt: string;
  customer: CustomerOption;
  invoice: { id: string; number: string | null };
}

export interface ReceiptDetail extends ReceiptRow {
  bankIban: string | null;
  createdBy: string | null;
}

/** GET /receipts/options/invoices: a customer's invoice that still has something due. */
export interface DueInvoice {
  id: string;
  number: string | null;
  issueDate: string | null;
  total: string;
  paid: string;
  due: string;
}

/** GET /customers/:id/statement. */
export interface Statement {
  opening: string;
  debit: string;
  credit: string;
  closing: string;
  entries: {
    date: string;
    type: 'INVOICE' | 'DEBIT' | 'CREDIT' | 'RECEIPT';
    id: string;
    number: string;
    invoice: { id: string; number: string | null } | null;
    debit: string;
    credit: string;
    balance: string;
  }[];
}

/** GET /reports/invoices | credit | debit. */
export interface DocumentReport {
  items: (Pick<DocumentRow, 'id' | 'kind' | 'profile' | 'status' | 'number' | 'issueDate' | 'noteType' | 'reason' | 'taxExclusive' | 'taxTotal' | 'taxInclusive' | 'original'> & {
    customer: { id: string; nameAr: string; nameEn: string; vatNumber: string | null } | null;
  })[];
  total: number;
  page: number;
  pageSize: number;
  sums: { taxExclusive: string; taxTotal: string; taxInclusive: string };
}

/** GET /reports/receipts. */
export interface ReceiptReport {
  items: Omit<ReceiptRow, 'createdAt'>[];
  total: number;
  page: number;
  pageSize: number;
  sums: { amount: string };
}

/** GET /reports/vat. */
export interface VatReport {
  rows: { kind: 'INVOICE' | 'DEBIT' | 'CREDIT'; profile: DocumentProfile; count: number; taxExclusive: string; taxTotal: string; taxInclusive: string }[];
  net: { taxExclusive: string; taxTotal: string; taxInclusive: string };
}

/** GET /home: the invoice cards (null without documents.view) and the certificate warning. */
export interface HomeSummary {
  cards: {
    review: number;
    rejected: number;
    unreported: number;
    month: { from: string; to: string; count: number; taxExclusive: string; taxInclusive: string };
  } | null;
  certificate: { expiresAt: string; daysLeft: number; expired: boolean } | null;
}

export type TicketStatus = 'OPEN' | 'CLOSED';

/** A row of GET /support/tickets (or /platform/tickets, which adds the company). */
export interface TicketRow {
  id: string;
  number: number;
  status: TicketStatus;
  createdAt: string;
  lastMessageAt: string;
  excerpt: string;
  messages: number;
  company?: { id: string; nameAr: string; nameEn: string };
}

/** GET /support/tickets/:id: the conversation; attachments are downloaded on their own. */
export interface TicketDetail {
  id: string;
  number: number;
  status: TicketStatus;
  createdAt: string;
  lastMessageAt: string;
  company?: { id: string; nameAr: string; nameEn: string };
  messages: {
    id: string;
    fromPlatform: boolean;
    author: string | null;
    body: string;
    attachmentName: string | null;
    attachmentType: string | null;
    createdAt: string;
  }[];
}
