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

// ---------------------------------------------------------------- branches

export const branchSchema = nationalAddressSchema.extend({
  nameAr: text(120).min(2),
  nameEn: text(120).min(2),
  crNumber: crNumberSchema.optional().or(z.literal('').transform(() => undefined)),
  /** Visible invoice number prefix of the branch: 2–6 Latin letters or digits, stored upper-case. */
  invoicePrefix: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{2,6}$/, 'invoicePrefix.invalid'),
  invoiceNumberStart: z.coerce.number().int().min(1).max(999_999_999).default(1),
  isActive: z.boolean().default(true),
});
export type BranchInput = z.infer<typeof branchSchema>;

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
  branchIds: z.array(z.string().min(1).max(40)).max(200),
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
 * Starts or resumes the link of a branch with ZATCA. The OTP (6 digits, from the Fatoora portal,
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
