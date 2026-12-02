'use client';

import { useTranslations } from 'next-intl';
import { useState, type SubmitEvent } from 'react';
import { useErrorText } from '@/components/form';
import { Button } from '@/components/ui';
import { api, ApiRequestError } from '@/lib/api.client';

/**
 * Only same-origin destinations are honoured after login (no open redirect). The value is parsed
 * with the browser's own URL parser, so tricks like "/\t/evil.example" can't slip past a prefix check.
 */
function safeNext(): string {
  const raw = new URLSearchParams(window.location.search).get('next');
  if (!raw) return '/';
  try {
    const url = new URL(raw, window.location.origin);
    // Return the absolute, validated URL: re-serialising a path like "//evil.example" would
    // turn it back into a protocol-relative (cross-origin) link.
    return url.origin === window.location.origin ? url.href : '/';
  } catch {
    return '/';
  }
}

const inputClass = 'block h-10 w-full rounded-md border border-rule-strong bg-sheet px-3 text-sm aria-[invalid=true]:border-st-bad';

export function LoginForm() {
  const t = useTranslations('auth');
  const errorText = useErrorText();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    try {
      await api('POST', '/auth/login', { login: String(data.get('login') ?? ''), password: String(data.get('password') ?? '') });
      // Full navigation so every server component re-renders with the new session.
      window.location.assign(safeNext());
    } catch (err) {
      const key = err instanceof ApiRequestError ? err.body.error : 'internal';
      setError(key === 'validation' ? 'auth.invalid' : key);
      setPending(false);
    }
  }

  const invalid = error ? true : undefined;
  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <div>
        <label htmlFor="login" className="mb-1 block text-xs font-medium">
          {t('login')}
        </label>
        <input id="login" name="login" autoComplete="username" required dir="ltr" className={inputClass} aria-invalid={invalid} aria-describedby={error ? 'login-error' : undefined} />
      </div>
      <div>
        <label htmlFor="password" className="mb-1 block text-xs font-medium">
          {t('password')}
        </label>
        <input id="password" name="password" type="password" autoComplete="current-password" required dir="ltr" className={inputClass} aria-invalid={invalid} aria-describedby={error ? 'login-error' : undefined} />
      </div>
      <p id="login-error" role="alert" className="min-h-5 text-sm text-st-bad">
        {error ? errorText(error) : null}
      </p>
      <Button type="submit" disabled={pending} className="h-10 w-full">
        {pending ? t('submitting') : t('submit')}
      </Button>
    </form>
  );
}
