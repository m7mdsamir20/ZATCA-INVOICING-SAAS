import { z } from 'zod';
import { PERMISSIONS } from './permissions.js';

/** Trimmed text; empty strings become undefined so optional fields stay optional. */
const text = (max: number) => z.string().trim().max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined));

/** Saudi VAT registration number: 15 digits, starts and ends with 3. */
export const vatNumberSchema = z
  .string()
  .trim()
  .regex(/^3\d{13}3$/, 'vatNumber.invalid');

/** Commercial registration number: 10 digits. */
export const crNumberSchema = z
  .string()
  .trim()
  .regex(/^\d{10}$/, 'crNumber.invalid');

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email('email.invalid')).pipe(z.string().max(190));

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9._-]{3,40}$/, 'username.invalid');

/** Saudi mobile: 05XXXXXXXX or +9665XXXXXXXX. */
export const phoneSchema = z
  .string()
  .trim()
  .regex(/^(\+9665|05)\d{8}$/, 'phone.invalid');

/**
 * Password policy: length over complexity (NIST 800-63B). Upper bound keeps Argon2 work bounded.
 */
export const passwordSchema = z.string().min(10, 'password.tooShort').max(128, 'password.tooLong');

/** Saudi national address — fields as in the reference system, with English variants. */
export const nationalAddressSchema = z.object({
  city: text(80).min(1),
  cityEn: optionalText(80),
  region: optionalText(80),
  regionEn: optionalText(80),
  district: optionalText(80),
  street: optionalText(120),
  streetEn: optionalText(120),
  buildingNumber: z
    .string()
    .trim()
    .regex(/^\d{4}$/, 'buildingNumber.invalid')
    .optional()
    .or(z.literal('').transform(() => undefined)),
  postalCode: z
    .string()
    .trim()
    .regex(/^\d{5}$/, 'postalCode.invalid')
    .optional()
    .or(z.literal('').transform(() => undefined)),
});

export const loginSchema = z.object({
  login: z.string().trim().toLowerCase().min(3).max(190),
  password: z.string().min(1).max(128),
});
export type LoginInput = z.infer<typeof loginSchema>;

/**
 * Second sign-in step: a 6-digit code from the authenticator app, or one of the one-time
 * recovery codes (XXXX-XXXX-XXXX-XXXX; dashes and spaces are ignored).
 */
export const mfaCodeSchema = z.object({
  code: z
    .string()
    .transform((v) => v.replace(/[\s-]/g, '').toUpperCase())
    .pipe(z.string().regex(/^(\d{6}|[A-Z2-7]{16})$/, 'mfa.invalid')),
});
export type MfaCodeInput = z.infer<typeof mfaCodeSchema>;

/** A user changing their own password. */
export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: passwordSchema,
});
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

/** A manager (or the platform admin) setting someone else's password. */
export const setUserPasswordSchema = z.object({ password: passwordSchema });
export type SetUserPasswordInput = z.infer<typeof setUserPasswordSchema>;

/** Email is contact information only — the system never sends mail. */
const optionalEmail = emailSchema.optional().or(z.literal('').transform(() => undefined));

// ---------------------------------------------------------------- platform: companies

export const createCompanySchema = z.object({
  nameAr: text(200).min(2),
  nameEn: text(200).min(2),
  vatNumber: vatNumberSchema,
  crNumber: crNumberSchema,
  subscriptionStart: z.iso.date(),
  subscriptionEnd: z.iso.date(),
  manager: z.object({
    name: text(120).min(2),
    username: usernameSchema,
    password: passwordSchema,
    email: optionalEmail,
    phone: phoneSchema.optional().or(z.literal('').transform(() => undefined)),
  }),
}).refine((v) => v.subscriptionEnd > v.subscriptionStart, {
  path: ['subscriptionEnd'],
  message: 'subscription.endBeforeStart',
});
export type CreateCompanyInput = z.infer<typeof createCompanySchema>;

export const updateSubscriptionSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED']),
  subscriptionStart: z.iso.date(),
  subscriptionEnd: z.iso.date(),
});
export type UpdateSubscriptionInput = z.infer<typeof updateSubscriptionSchema>;

// ---------------------------------------------------------------- company profile

export const companyProfileSchema = nationalAddressSchema.extend({
  nameAr: text(200).min(2),
  nameEn: text(200).min(2),
  crNumber: crNumberSchema,
  otherId: optionalText(40),
  phone: optionalText(30),
  email: optionalEmail,
  website: optionalText(190),
  phase1StartDate: z.iso.date().optional().or(z.literal('').transform(() => undefined)),
  phase2StartDate: z.iso.date().optional().or(z.literal('').transform(() => undefined)),
});
export type CompanyProfileInput = z.infer<typeof companyProfileSchema>;

/**
 * Visible invoice numbers (INV-000154), set by the company manager: a prefix of 2–6 Latin letters or
 * digits (stored upper-case) and the first number. Required to issue; fixed after the first document.
 */
export const invoiceNumberingSchema = z.object({
  invoicePrefix: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{2,6}$/, 'invoicePrefix.invalid'),
  invoiceNumberStart: z.coerce.number().int().min(1).max(999_999_999).default(1),
});
export type InvoiceNumberingInput = z.infer<typeof invoiceNumberingSchema>;

// ---------------------------------------------------------------- bank accounts

/** ISO 13616 mod-97 check on an IBAN with spaces already removed. */
export function isValidIbanChecksum(iban: string): boolean {
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let remainder = 0;
  for (const char of rearranged) {
    const value = /[A-Z]/.test(char) ? String(char.charCodeAt(0) - 55) : char;
    for (const digit of value) remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder === 1;
}

/** Saudi IBAN: "SA" + 22 digits (spaces allowed on input), with a valid checksum. */
export const ibanSchema = z
  .string()
  .transform((v) => v.replace(/\s+/g, '').toUpperCase())
  .pipe(z.string().regex(/^SA\d{22}$/, 'iban.invalid'))
  .refine(isValidIbanChecksum, 'iban.invalid');

export const bankAccountSchema = z.object({
  bankName: text(120).min(2),
  accountName: text(120).min(2),
  iban: ibanSchema,
  accountNumber: z
    .string()
    .trim()
    .regex(/^[0-9A-Za-z-]{4,40}$/, 'accountNumber.invalid')
    .optional()
    .or(z.literal('').transform(() => undefined)),
});
export type BankAccountInput = z.infer<typeof bankAccountSchema>;

// ---------------------------------------------------------------- VAT rates

/**
 * A VAT rate applies to invoices whose SUPPLY date is on/after `effectiveFrom`. Rates are never
 * edited: a change is a new rate with its own date, so issued invoices keep the rate they used.
 */
export const taxRateSchema = z.object({
  ratePercent: z
    .string()
    .trim()
    .regex(/^\d{1,3}(\.\d{1,2})?$/, 'taxRate.invalid')
    .refine((v) => Number(v) <= 100, 'taxRate.invalid'),
  effectiveFrom: z.iso.date(),
});
export type TaxRateInput = z.infer<typeof taxRateSchema>;

// ---------------------------------------------------------------- roles & users

export const roleSchema = z.object({
  nameAr: text(80).min(2),
  nameEn: text(80).min(2),
  permissions: z.array(z.enum(PERMISSIONS)).max(PERMISSIONS.length),
});
export type RoleInput = z.infer<typeof roleSchema>;

export const createUserSchema = z.object({
  name: text(120).min(2),
  username: usernameSchema,
  password: passwordSchema,
  email: optionalEmail,
  phone: phoneSchema.optional().or(z.literal('').transform(() => undefined)),
  roleId: z.string().min(1).max(40),
});
export type CreateUserInput = z.infer<typeof createUserSchema>;

export const updateUserSchema = createUserSchema.omit({ username: true, password: true }).extend({
  status: z.enum(['ACTIVE', 'DISABLED']),
});
export type UpdateUserInput = z.infer<typeof updateUserSchema>;

/** Generic id param — cuid-like ids are lowercase alphanumerics. */
export const idSchema = z.string().regex(/^[a-z0-9]{10,40}$/);

/** Company logo (printed on invoices): PNG or JPEG, at most this many bytes. */
export const LOGO_MAX_BYTES = 512 * 1024;

// ---------------------------------------------------------------- ZATCA onboarding

/** 1100 standard + simplified, 1000 standard (B2B) only, 0100 simplified (B2C) only. */
export const zatcaInvoiceTypes = ['1100', '1000', '0100'] as const;
export type ZatcaInvoiceType = (typeof zatcaInvoiceTypes)[number];

/**
 * Starts or resumes the company's link with ZATCA. The OTP (6 digits, from the Fatoora portal,
 * valid one hour, single use) is needed only for the first step and is never stored.
 */
export const zatcaOnboardSchema = z.object({
  invoiceType: z.enum(zatcaInvoiceTypes),
  otp: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'otp.invalid')
    .optional()
    .or(z.literal('').transform(() => undefined)),
});
export type ZatcaOnboardInput = z.infer<typeof zatcaOnboardSchema>;

// ---------------------------------------------------------------- lists

/** Server-side paging and search for every list page (`?q=&page=`). */
export const listQuerySchema = z.object({
  q: z.string().trim().max(100).optional().transform((v) => (v ? v : undefined)),
  page: z.coerce.number().int().min(1).max(100_000).catch(1).default(1),
  pageSize: z.coerce.number().int().min(5).max(100).catch(25).default(25),
});
export type ListQuery = z.infer<typeof listQuerySchema>;

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

// ---------------------------------------------------------------- customers, projects, purchase orders

export const customerTypes = ['COMPANY', 'INDIVIDUAL'] as const;
export type CustomerType = (typeof customerTypes)[number];

/** APEX P5 fields (docs/UI_PLAN.md §3.5). The VAT number is required for companies. */
export const customerSchema = nationalAddressSchema
  .extend({
    type: z.enum(customerTypes),
    nameAr: text(200).min(2),
    nameEn: text(200).min(2),
    vatNumber: vatNumberSchema.optional().or(z.literal('').transform(() => undefined)),
    crNumber: crNumberSchema.optional().or(z.literal('').transform(() => undefined)),
    otherId: optionalText(40),
    phone: phoneSchema.optional().or(z.literal('').transform(() => undefined)),
    email: optionalEmail,
    website: optionalText(190),
    notes: optionalText(2000),
  })
  .refine((v) => v.type !== 'COMPANY' || v.vatNumber, { path: ['vatNumber'], message: 'vatNumber.required' });
export type CustomerInput = z.infer<typeof customerSchema>;

export const customerListSchema = listQuerySchema.extend({
  type: z.enum(customerTypes).optional().catch(undefined),
});

export const projectSchema = z.object({
  name: text(200).min(2),
  customerId: z.string().trim().min(1, 'customer.required').max(40),
});
export type ProjectInput = z.infer<typeof projectSchema>;

export const projectListSchema = listQuerySchema.extend({
  customerId: z.string().trim().max(40).optional().catch(undefined).transform((v) => (v ? v : undefined)),
});

export const purchaseOrderSchema = z.object({
  number: text(60).min(1),
  projectId: z.string().trim().min(1, 'project.required').max(40),
});
export type PurchaseOrderInput = z.infer<typeof purchaseOrderSchema>;

export const purchaseOrderListSchema = listQuerySchema.extend({
  projectId: z.string().trim().max(40).optional().catch(undefined).transform((v) => (v ? v : undefined)),
  customerId: z.string().trim().max(40).optional().catch(undefined).transform((v) => (v ? v : undefined)),
});

// ---------------------------------------------------------------- invoices and notes (M5)

export const documentKinds = ['INVOICE', 'CREDIT', 'DEBIT'] as const;
export type DocumentKind = (typeof documentKinds)[number];
export const documentProfiles = ['STANDARD', 'SIMPLIFIED'] as const;
export type DocumentProfile = (typeof documentProfiles)[number];
/** DRAFT = "under review"; ISSUED = approved and signed, waiting for ZATCA's answer. */
export const documentStatuses = ['DRAFT', 'ISSUED', 'CLEARED', 'REPORTED', 'REJECTED'] as const;
export type DocumentStatus = (typeof documentStatuses)[number];
export const paymentMethods = ['CASH', 'CREDIT', 'BANK_TRANSFER', 'CARD', 'OTHER'] as const;
export type PaymentMethod = (typeof paymentMethods)[number];
/** Credit note types (docs/UI_PLAN.md §3.3, "method 2"). */
export const creditNoteTypes = ['RETURN', 'DISCOUNT', 'PRICE', 'CANCEL'] as const;
export type CreditNoteType = (typeof creditNoteTypes)[number];

const optionalId = z
  .string()
  .trim()
  .max(40)
  .optional()
  .transform((v) => (v ? v : undefined));
const isoDate = (key: string) => z.iso.date(key);
/** A non-negative decimal sent as text (never a float): up to 12 integer digits and `scale` decimals. */
const decimalText = (scale: number, key: string) =>
  z
    .union([z.string(), z.number()])
    .transform((v) => String(v).trim())
    .pipe(z.string().regex(new RegExp(String.raw`^\d{1,12}(\.\d{1,${scale}})?$`), key));

export const documentLineSchema = z.object({
  description: text(1000).min(1, 'line.description'),
  quantity: decimalText(6, 'line.quantity').refine((v) => Number(v) > 0, 'line.quantity'),
  unitPrice: decimalText(6, 'line.unitPrice'),
});
export type DocumentLineInput = z.infer<typeof documentLineSchema>;

const lines = z.array(documentLineSchema).min(1, 'lines.required').max(500);

/** An invoice draft. The VAT rate comes from the company's rates (supply date), never from here. */
export const invoiceSchema = z
  .object({
    profile: z.enum(documentProfiles),
    customerId: optionalId,
    projectId: optionalId,
    purchaseOrderId: optionalId,
    supplyDate: isoDate('date.invalid'),
    dueDate: isoDate('date.invalid'),
    paymentMethod: z.enum(paymentMethods),
    discount: decimalText(2, 'discount.invalid').default('0'),
    lines,
  })
  .superRefine((v, ctx) => {
    if (v.profile === 'STANDARD' && !v.customerId) ctx.addIssue({ code: 'custom', path: ['customerId'], message: 'customer.required' });
    if ((v.projectId || v.purchaseOrderId) && !v.customerId) ctx.addIssue({ code: 'custom', path: ['customerId'], message: 'customer.required' });
    if (v.purchaseOrderId && !v.projectId) ctx.addIssue({ code: 'custom', path: ['projectId'], message: 'project.required' });
    if (v.dueDate < v.supplyDate) ctx.addIssue({ code: 'custom', path: ['dueDate'], message: 'dueDate.beforeSupply' });
  });
export type InvoiceInput = z.infer<typeof invoiceSchema>;

/** A credit or debit note draft on an accepted invoice. Dates and payment come from the invoice. */
export const noteSchema = z
  .object({
    kind: z.enum(['CREDIT', 'DEBIT']),
    originalId: z.string().trim().min(1, 'original.required').max(40),
    noteType: z.enum(creditNoteTypes).optional(),
    reason: text(500).min(3, 'reason.required'),
    lines,
  })
  .superRefine((v, ctx) => {
    if (v.kind === 'CREDIT' && !v.noteType) ctx.addIssue({ code: 'custom', path: ['noteType'], message: 'noteType.required' });
  });
export type NoteInput = z.infer<typeof noteSchema>;

const listFilter = <T extends readonly [string, ...string[]]>(values: T) => z.enum(values).optional().catch(undefined);

export const documentListSchema = listQuerySchema.extend({
  status: listFilter(documentStatuses),
  /** "pending": simplified documents not reported yet. */
  tab: listFilter(['review', 'accepted', 'rejected', 'pending'] as const),
  profile: listFilter(documentProfiles),
  kind: listFilter(['CREDIT', 'DEBIT'] as const),
  noteType: listFilter(creditNoteTypes),
  customerId: optionalId.catch(undefined),
  from: z.iso.date().optional().catch(undefined),
  to: z.iso.date().optional().catch(undefined),
});
export type DocumentListQuery = z.infer<typeof documentListSchema>;

/** Live totals for a form being filled in (the browser never computes money itself). */
export const documentPreviewSchema = z.object({
  supplyDate: z.iso.date().optional(),
  /** Notes: the rate comes from the original invoice. */
  originalId: optionalId,
  discount: decimalText(2, 'discount.invalid').default('0'),
  lines: z.array(documentLineSchema).max(500),
});
export type DocumentPreviewInput = z.infer<typeof documentPreviewSchema>;

// ---------------------------------------------------------------- receipts (M6)

/** How a customer paid (APEX P96 "طريقة السداد"): the invoice's methods without "on credit". */
export const receiptMethods = ['CASH', 'BANK_TRANSFER', 'CARD', 'OTHER'] as const;
export type ReceiptMethod = (typeof receiptMethods)[number];

/** APEX P96 fields (docs/UI_PLAN.md §3.4). The bank is the company's account, taken by the server. */
export const receiptSchema = z.object({
  date: isoDate('date.invalid'),
  customerId: z.string().trim().min(1, 'customer.required').max(40),
  invoiceId: z.string().trim().min(1, 'invoice.required').max(40),
  amount: decimalText(2, 'amount.invalid').refine((v) => /[1-9]/.test(v), 'amount.invalid'),
  paymentMethod: z.enum(receiptMethods),
  description: text(500).min(3, 'description.required'),
});
export type ReceiptInput = z.infer<typeof receiptSchema>;

export const receiptListSchema = listQuerySchema.extend({
  customerId: optionalId.catch(undefined),
  invoiceId: optionalId.catch(undefined),
  paymentMethod: listFilter(receiptMethods),
  from: z.iso.date().optional().catch(undefined),
  to: z.iso.date().optional().catch(undefined),
});
export type ReceiptListQuery = z.infer<typeof receiptListSchema>;

// ---------------------------------------------------------------- reports (M6)

/** The reports page (docs/UI_PLAN.md §3.8): one report at a time, each over a period. */
export const reportKinds = ['invoices', 'credit', 'debit', 'receipts', 'vat'] as const;
export type ReportKind = (typeof reportKinds)[number];

export const reportQuerySchema = listQuerySchema.extend({
  from: z.iso.date().optional().catch(undefined),
  to: z.iso.date().optional().catch(undefined),
  customerId: optionalId.catch(undefined),
  noteType: listFilter(creditNoteTypes),
  profile: listFilter(documentProfiles),
});
export type ReportQuery = z.infer<typeof reportQuerySchema>;

// ---------------------------------------------------------------- support tickets (M6)

/** Fits the API's 1 MB JSON body once base64-encoded. */
export const SUPPORT_ATTACHMENT_MAX_BYTES = 700 * 1024;
export const ticketStatuses = ['OPEN', 'CLOSED'] as const;
export type TicketStatus = (typeof ticketStatuses)[number];

/** A file sent as a data: URL inside the JSON body (the CSRF rule: JSON bodies only). */
const attachmentSchema = z.object({
  name: z.string().trim().min(1).max(200),
  dataUrl: z.string().max(Math.ceil((SUPPORT_ATTACHMENT_MAX_BYTES * 4) / 3) + 100),
});

/** A new ticket (APEX P52: the description) or a reply; either may carry one attachment. */
export const ticketMessageSchema = z.object({
  body: text(5000).min(3, 'ticket.body'),
  attachment: attachmentSchema.optional(),
});
export type TicketMessageInput = z.infer<typeof ticketMessageSchema>;

export const ticketStatusSchema = z.object({ status: z.enum(ticketStatuses) });

export const ticketListSchema = listQuerySchema.extend({
  status: listFilter(ticketStatuses),
});
export type TicketListQuery = z.infer<typeof ticketListSchema>;
