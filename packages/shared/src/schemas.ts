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
  invoiceNumberStart: z.coerce.number().int().min(1).max(999_999_999).default(1),
  isActive: z.boolean().default(true),
});
export type BranchInput = z.infer<typeof branchSchema>;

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
