import type { Permission } from './permissions.js';

/** What the API returns from GET /auth/me — the only identity shape the web app sees. */
export interface CurrentUser {
  id: string;
  name: string;
  username: string;
  email: string | null;
  locale: 'ar' | 'en';
  isPlatformAdmin: boolean;
  company: {
    id: string;
    nameAr: string;
    nameEn: string;
  } | null;
  role: { id: string; key: string | null; nameAr: string; nameEn: string } | null;
  permissions: Permission[];
  branches: { id: string; nameAr: string; nameEn: string }[];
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
