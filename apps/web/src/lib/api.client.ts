'use client';

import type { ApiErrorBody } from '@zatca/shared';

export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.error);
  }
}

/**
 * Browser → same-origin /api (proxied to the API). The browser adds our Origin header,
 * which the API requires for every state-changing request.
 */
export async function api<T = void>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? { accept: 'application/json' } : { accept: 'application/json', 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiRequestError(0, { error: 'network' });
  }
  if (res.status === 401 && path !== '/auth/login') {
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- full reload after the session ended
    window.location.assign('/login');
    throw new ApiRequestError(401, { error: 'auth.required' });
  }
  if (res.status === 204) return undefined as T;
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    // The API always answers errors as JSON; a 5xx without it comes from the proxy (API down).
    const err =
      data && typeof data === 'object' && 'error' in data ? (data as ApiErrorBody) : { error: res.status >= 500 ? 'network' : 'internal' };
    throw new ApiRequestError(res.status, err);
  }
  return data as T;
}
