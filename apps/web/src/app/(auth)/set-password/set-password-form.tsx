'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useState, type SubmitEvent } from 'react';
import { useErrorText } from '@/components/form';
import { Button } from '@/components/ui';
import { api, ApiRequestError } from '@/lib/api.client';

const inputClass = 'block h-10 w-full rounded-md border border-rule-strong bg-sheet px-3 text-sm aria-[invalid=true]:border-st-bad';

/**
 * The token arrives in the URL fragment (#token=…), which browsers never send to servers or
 * put in Referer headers. We read it once, then drop it from the address bar.
 */
export function SetPasswordForm() {
  const t = useTranslations('auth');
  const errorText = useErrorText();
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const value = new URLSearchParams(window.location.hash.slice(1)).get('token');
    // Reading the URL fragment is only possible after mount. The effect may run twice (Strict
    // Mode); the second run sees the cleaned URL and must keep the token from the first.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setToken((previous) => value ?? previous ?? null);
    if (value) window.history.replaceState(null, '', window.location.pathname);
  }, []);

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const password = String(data.get('password') ?? '');
    if (password !== String(data.get('confirm') ?? '')) {
      setError('password.mismatch');
      return;
    }
    setPending(true);
    setError(null);
    try {
      await api('POST', '/auth/set-password', { token, password });
      setDone(true);
    } catch (err) {
      const body = err instanceof ApiRequestError ? err.body : { error: 'internal' };
      setError(body.fields?.password ?? body.error);
    } finally {
      setPending(false);
    }
  }

  if (token === undefined) return null;
  if (!token) return <p className="rounded-md border border-st-bad/30 bg-sheet p-4 text-st-bad">{t('missingToken')}</p>;
  if (done) {
    return (
      <div className="space-y-4">
        <p role="status" className="text-st-ok">
          {t('setDone')}
        </p>
        <Link href="/login" className="inline-flex h-10 w-full items-center justify-center rounded-md bg-ledger text-sm font-medium text-white hover:bg-ledger-hover">
          {t('goToLogin')}
        </Link>
      </div>
    );
  }

  const invalid = error ? true : undefined;
  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <div>
        <label htmlFor="password" className="mb-1 block text-xs font-medium">
          {t('newPassword')}
        </label>
        <input id="password" name="password" type="password" autoComplete="new-password" minLength={10} required dir="ltr" className={inputClass} aria-invalid={invalid} aria-describedby="set-error" />
      </div>
      <div>
        <label htmlFor="confirm" className="mb-1 block text-xs font-medium">
          {t('confirmPassword')}
        </label>
        <input id="confirm" name="confirm" type="password" autoComplete="new-password" required dir="ltr" className={inputClass} aria-invalid={invalid} aria-describedby="set-error" />
      </div>
      <p id="set-error" role="alert" className="min-h-5 text-sm text-st-bad">
        {error ? errorText(error) : null}
      </p>
      <Button type="submit" disabled={pending} className="h-10 w-full">
        {pending ? t('submitting') : t('setSubmit')}
      </Button>
    </form>
  );
}
