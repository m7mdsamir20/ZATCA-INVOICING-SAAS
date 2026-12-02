import 'server-only';
import type { CurrentUser } from '@zatca/shared';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { cache } from 'react';

const API_URL = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4000';

/**
 * Server-side GET to the API, forwarding the browser's session cookie.
 * 401 → login, 403/404 → not found (we never reveal that something exists but is off-limits).
 */
export async function apiGet<T>(path: string): Promise<T> {
  const cookieHeader = (await cookies()).toString();
  let res: Response;
  try {
    res = await fetch(`${API_URL}/api${path}`, {
      headers: { cookie: cookieHeader, accept: 'application/json' },
      cache: 'no-store',
    });
  } catch (cause) {
    throw new Error('API unreachable', { cause });
  }
  if (res.status === 401) redirect('/login');
  if (res.status === 403 || res.status === 404) notFound();
  if (!res.ok) throw new Error(`API ${path} failed with ${res.status}`);
  return (await res.json()) as T;
}

/** The signed-in user, fetched once per request. */
export const getMe = cache(() => apiGet<CurrentUser>('/auth/me'));
