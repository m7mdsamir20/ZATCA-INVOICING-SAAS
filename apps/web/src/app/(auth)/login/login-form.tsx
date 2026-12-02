'use client';

import type { LoginStep, MfaEnrollment } from '@zatca/shared';
import { useTranslations } from 'next-intl';
import { useEffect, useState, type SubmitEvent } from 'react';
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

/** Full navigation so every server component re-renders with the new session. */
const enterApp = () => window.location.assign(safeNext());

const inputClass = 'block h-10 w-full rounded-md border border-rule-strong bg-sheet px-3 text-sm aria-[invalid=true]:border-st-bad';

type Step = 'password' | 'totp' | 'enroll' | 'codes';

/**
 * Sign-in: password, then — for accounts with two-step sign-in (every platform admin) — the
 * authenticator code. The first time, the admin scans a QR code and receives recovery codes.
 */
export function LoginForm() {
  const t = useTranslations('auth');
  const errorText = useErrorText();
  const [step, setStep] = useState<Step>('password');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);

  /** Runs one sign-in request; moves to the step the API asks for. */
  async function run(request: () => Promise<LoginStep>) {
    setPending(true);
    setError(null);
    try {
      const result = await request();
      if (result.recoveryCodes?.length) {
        setRecoveryCodes(result.recoveryCodes);
        setStep('codes');
      } else if (result.next === 'done') {
        enterApp();
        return;
      } else {
        setStep(result.next);
      }
    } catch (err) {
      const key = err instanceof ApiRequestError ? (err.body.fields?.code ?? err.body.error) : 'internal';
      // The second step expired (or too many wrong codes): start again from the password.
      if (key === 'auth.mfaExpired' || key === 'auth.locked') setStep('password');
      setError(key === 'validation' ? 'auth.invalid' : key);
    }
    setPending(false);
  }

  const submitPassword = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void run(() =>
      api<LoginStep>('POST', '/auth/login', { login: String(data.get('login') ?? ''), password: String(data.get('password') ?? '') }),
    );
  };

  const submitCode = (path: '/auth/login/totp' | '/auth/login/enroll/confirm') => (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get('code') ?? '');
    void run(() => api<LoginStep>('POST', path, { code }));
  };

  const errorLine = (
    <p id="login-error" role="alert" className="min-h-5 text-sm text-st-bad">
      {error ? errorText(error) : null}
    </p>
  );
  const invalid = error ? true : undefined;

  if (step === 'codes') return <RecoveryCodes codes={recoveryCodes} />;

  if (step === 'totp' || step === 'enroll') {
    return (
      <form onSubmit={submitCode(step === 'totp' ? '/auth/login/totp' : '/auth/login/enroll/confirm')} className="space-y-4" noValidate>
        <div>
          <h2 className="text-base font-semibold">{t(step === 'totp' ? 'mfa.codeTitle' : 'mfa.enrollTitle')}</h2>
          <p className="mt-1 text-sm leading-relaxed text-muted">{t(step === 'totp' ? 'mfa.codeLead' : 'mfa.enrollLead')}</p>
        </div>
        {step === 'enroll' && <Enrollment onErrorAction={(key) => { setError(key); setStep('password'); }} />}
        <div>
          <label htmlFor="code" className="mb-1 block text-xs font-medium">
            {t('mfa.code')}
          </label>
          <input
            id="code"
            name="code"
            required
            autoFocus
            autoComplete="one-time-code"
            inputMode={step === 'enroll' ? 'numeric' : 'text'}
            dir="ltr"
            spellCheck={false}
            className={`${inputClass} num tracking-widest`}
            aria-invalid={invalid}
            aria-describedby={error ? 'login-error code-hint' : 'code-hint'}
          />
          {step === 'totp' && (
            <p id="code-hint" className="mt-1 text-xs text-muted">
              {t('mfa.recoveryHint')}
            </p>
          )}
        </div>
        {errorLine}
        <Button type="submit" disabled={pending} className="h-10 w-full">
          {pending ? t('mfa.verifying') : t(step === 'totp' ? 'mfa.verify' : 'mfa.enable')}
        </Button>
        <Button type="button" variant="ghost" className="h-9 w-full" onClick={() => { setError(null); setStep('password'); }}>
          {t('mfa.back')}
        </Button>
      </form>
    );
  }

  return (
    <form onSubmit={submitPassword} className="space-y-4" noValidate>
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
      {errorLine}
      <Button type="submit" disabled={pending} className="h-10 w-full">
        {pending ? t('submitting') : t('submit')}
      </Button>
    </form>
  );
}

/** QR code + the same secret as text, fetched once when the setup step opens. */
function Enrollment({ onErrorAction }: { onErrorAction: (key: string) => void }) {
  const t = useTranslations('auth.mfa');
  const [enrollment, setEnrollment] = useState<MfaEnrollment | null>(null);

  useEffect(() => {
    let active = true;
    api<MfaEnrollment>('POST', '/auth/login/enroll')
      .then((data) => active && setEnrollment(data))
      .catch((err: unknown) => active && onErrorAction(err instanceof ApiRequestError ? err.body.error : 'internal'));
    return () => {
      active = false;
    };
    // Fetch once per setup step; the API returns the same secret for the whole step anyway.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!enrollment) return <p className="text-sm text-muted">{t('loadingQr')}</p>;
  return (
    <div className="space-y-3">
      {/* eslint-disable-next-line @next/next/no-img-element -- a data: URL generated by our API */}
      <img src={enrollment.qrDataUrl} alt={t('qrAlt')} width={220} height={220} className="mx-auto rounded-md border border-rule bg-white p-2" />
      <div>
        <p className="text-xs text-muted">{t('manual')}</p>
        <p dir="ltr" className="num mt-1 select-all break-all rounded-md bg-sheet px-3 py-2 text-center text-sm font-medium tracking-wider">
          {enrollment.secret}
        </p>
      </div>
    </div>
  );
}

/** Shown once, right after setup. */
function RecoveryCodes({ codes }: { codes: string[] }) {
  const t = useTranslations('auth.mfa');
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-semibold">{t('codesTitle')}</h2>
        <p className="mt-1 text-sm leading-relaxed text-muted">{t('codesLead')}</p>
      </div>
      <ol dir="ltr" className="num grid grid-cols-2 gap-2 rounded-md border border-rule bg-sheet p-3 text-sm font-medium">
        {codes.map((code) => (
          <li key={code} className="select-all text-center">
            {code}
          </li>
        ))}
      </ol>
      <Button
        type="button"
        variant="ghost"
        className="h-9 w-full"
        onClick={() => {
          void navigator.clipboard.writeText(codes.join('\n')).then(() => setCopied(true));
        }}
      >
        {copied ? t('copied') : t('copy')}
      </Button>
      <Button type="button" className="h-10 w-full" onClick={enterApp}>
        {t('continue')}
      </Button>
    </div>
  );
}
