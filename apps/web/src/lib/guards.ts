import 'server-only';
import type { CurrentUser, Permission } from '@zatca/shared';
import { notFound, redirect } from 'next/navigation';
import { getMe } from './api.server';

/**
 * Page-level guards. They only decide what to render — every API call is still authorised
 * by the API itself, so a missed guard here can never leak data.
 */

export async function requirePlatformAdmin(): Promise<CurrentUser> {
  const me = await getMe();
  if (!me.isPlatformAdmin) notFound();
  return me;
}

export async function requireCompanyUser(...anyOf: Permission[]): Promise<CurrentUser> {
  const me = await getMe();
  if (me.isPlatformAdmin) redirect('/platform/companies');
  if (anyOf.length > 0 && !anyOf.some((p) => me.permissions.includes(p))) notFound();
  return me;
}
