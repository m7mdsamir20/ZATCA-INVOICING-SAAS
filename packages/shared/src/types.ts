import type { Permission } from './permissions.js';

/** What the API returns from GET /auth/me — the only identity shape the web app sees. */
export interface CurrentUser {
  id: string;
  name: string;
  username: string;
  email: string | null;
  locale: 'ar' | 'en';
  isPlatformAdmin: boolean;
  /** The platform admin set this password: the user must choose their own before anything else. */
  mustChangePassword: boolean;
  company: {
    id: string;
    nameAr: string;
    nameEn: string;
  } | null;
  role: { id: string; key: string | null; nameAr: string; nameEn: string } | null;
  permissions: Permission[];
  branches: { id: string; nameAr: string; nameEn: string }[];
}

/**
 * Answer of every sign-in step: `done` = signed in; `totp` = enter the authenticator code;
 * `enroll` = set up the authenticator app first (platform administrators must have one).
 */
export interface LoginStep {
  next: 'done' | 'totp' | 'enroll';
  /** Only right after setting up the authenticator: shown once, never again. */
  recoveryCodes?: string[];
}

/** What the authenticator app needs: scan the QR code or type the secret by hand. */
export interface MfaEnrollment {
  secret: string;
  otpauthUrl: string;
  qrDataUrl: string;
}

export interface ApiErrorBody {
  error: string;
  /** Field → message key, for form validation errors. */
  fields?: Record<string, string>;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}
