'use client';

import { Check, Circle, LoaderCircle, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { Form, SelectField, TextField } from '@/components/form';
import { Detail, Section, Sheet, Stamp, cx } from '@/components/ui';
import { api } from '@/lib/api.client';
import { formatDate, formatDateTime } from '@/lib/format';
import type { ZatcaStatus, ZatcaStep } from '@/lib/types';

const STEPS = ['CSID', 'CHECKS', 'PRODUCTION'] as const;
const ORDER: Record<ZatcaStep, number> = { CSID: 0, CHECKS: 1, PRODUCTION: 2, ACTIVE: 3 };
const POLL_MS = 1500;

type StepState = 'done' | 'running' | 'failed' | 'waiting';

function stateOf(step: (typeof STEPS)[number], status: ZatcaStatus): StepState {
  const current = status.step ? ORDER[status.step] : 0;
  if (ORDER[step] < current) return 'done';
  if (ORDER[step] > current) return 'waiting';
  if (status.running) return 'running';
  return status.lastError ? 'failed' : 'waiting';
}

const stepIcon: Record<StepState, typeof Check> = { done: Check, running: LoaderCircle, failed: X, waiting: Circle };
const stepTone: Record<StepState, string> = {
  done: 'text-st-ok',
  running: 'text-st-info',
  failed: 'text-st-bad',
  waiting: 'text-st-draft',
};

/**
 * "ربط مع هيئة الزكاة" (docs/UI_PLAN.md): invoice type + OTP → one button → the three steps tick
 * themselves. The API runs the steps in the background; this polls until the run ends.
 */
export function ZatcaLink({ branchId, initial }: { branchId: string; initial: ZatcaStatus }) {
  const t = useTranslations('zatca');
  const locale = useLocale();
  const router = useRouter();
  const [status, setStatus] = useState(initial);

  useEffect(() => {
    if (!status.running) return;
    const timer = setTimeout(async () => {
      try {
        const next = await api<ZatcaStatus>('GET', `/company/branches/${branchId}/zatca`);
        setStatus(next);
        if (!next.running) router.refresh();
      } catch {
        // Keep polling: a blip in the connection should not freeze the steps.
        setStatus((s) => ({ ...s }));
      }
    }, POLL_MS);
    return () => clearTimeout(timer);
  }, [status, branchId, router]);

  async function start(data: FormData) {
    const otp = String(data.get('otp') ?? '');
    const next = await api<ZatcaStatus>('POST', `/company/branches/${branchId}/zatca/onboard`, {
      invoiceType: String(data.get('invoiceType') ?? ''),
      ...(otp ? { otp } : {}),
    });
    setStatus(next);
  }

  const linked = status.step === 'ACTIVE';
  const needsOtp = !status.step || status.step === 'CSID';
  const started = status.step !== null;

  return (
    <Sheet className="mt-5">
      <div className="flex flex-wrap items-center gap-3 border-b border-rule px-5 py-3">
        <h2 className="text-base font-semibold">{t('title')}</h2>
        {linked ? <Stamp tone="ok">{t('linked')}</Stamp> : started && !status.running && <Stamp tone="pending">{t('incomplete')}</Stamp>}
      </div>

      {linked ? (
        <Section hint={t('linkedNote')}>
          <dl className="contents">
            <Detail label={t('env.label')}>{t(`env.${status.env}`)}</Detail>
            <Detail label={t('invoiceType.label')}>{status.invoiceType ? t(`invoiceType.${status.invoiceType}`) : '—'}</Detail>
            <Detail label={t('linkedAt')}>{formatDateTime(status.linkedAt, locale)}</Detail>
            <Detail label={t('certExpiresAt')}>{formatDate(status.certExpiresAt, locale)}</Detail>
            <div className="sm:col-span-2">
              <Detail label={t('certSerial')}>
                <span dir="ltr" className="num break-all text-sm">
                  {status.certSerial ?? '—'}
                </span>
              </Detail>
            </div>
          </dl>
        </Section>
      ) : (
        <>
          {started && <Steps status={status} />}
          {status.lastError && !status.running && <LastError error={status.lastError} />}
          {status.running ? (
            <p role="status" className="flex items-center gap-2 px-5 py-4 text-sm text-st-info">
              <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
              {t('running')}
            </p>
          ) : (
            <Form action={start} submitLabel={started ? t('resume') : t('start')}>
              <Section hint={started ? undefined : t('intro')}>
                <dl>
                  <Detail label={t('env.label')}>{t(`env.${status.env}`)}</Detail>
                </dl>
                <SelectField
                  name="invoiceType"
                  label={t('invoiceType.label')}
                  defaultValue={status.invoiceType ?? '1100'}
                  // The type is in the certificate request: it can change only before the first step succeeds.
                  disabled={!needsOtp}
                  options={(['1100', '1000', '0100'] as const).map((v) => ({ value: v, label: t(`invoiceType.${v}`) }))}
                />
                {!needsOtp && <input type="hidden" name="invoiceType" value={status.invoiceType ?? '1100'} />}
                {needsOtp ? (
                  <TextField
                    name="otp"
                    label={t('otp')}
                    required
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    dir="ltr"
                    hint={t(`otpHint.${status.env}`)}
                  />
                ) : (
                  <p className="self-end text-xs text-muted sm:col-span-2">{t('resumeHint')}</p>
                )}
              </Section>
            </Form>
          )}
        </>
      )}
    </Sheet>
  );
}

function Steps({ status }: { status: ZatcaStatus }) {
  const t = useTranslations('zatca');
  return (
    <ol className="flex flex-wrap gap-x-8 gap-y-3 border-b border-rule px-5 py-4" aria-live="polite">
      {STEPS.map((step, i) => {
        const state = stateOf(step, status);
        const Icon = stepIcon[state];
        return (
          <li key={step} className="flex items-center gap-2 text-sm">
            <span className={cx('flex size-6 items-center justify-center rounded-full border border-current', stepTone[state])}>
              <Icon className={cx('size-3.5', state === 'running' && 'animate-spin motion-reduce:animate-none')} aria-hidden />
            </span>
            <span className={cx(state === 'waiting' && 'text-muted')}>
              <span className="num me-1 text-muted">{i + 1}.</span>
              {t(`steps.${step}`)}
            </span>
            <span className="sr-only">({t(`stepState.${state}`)})</span>
          </li>
        );
      })}
    </ol>
  );
}

function LastError({ error }: { error: NonNullable<ZatcaStatus['lastError']> }) {
  const t = useTranslations('zatca');
  const summary = error.status === 0 ? t('unreachable') : error.status === -1 ? t('internal') : t('failed', { step: t(`steps.${error.step === 'ACTIVE' ? 'PRODUCTION' : error.step}`) });
  const fromZatca = error.status > 0 && error.messages.length > 0;
  // "standard:credit" → "إشعار دائن ضريبي"
  const documentLabel = (doc: string) => {
    const key = `documents.${doc.replace(':', '.')}`;
    return t.has(key) ? t(key) : doc;
  };
  return (
    <div role="alert" className="border-b border-rule bg-st-bad/5 px-5 py-4 text-sm">
      <p className="font-medium text-st-bad">{summary}</p>
      {error.retry && error.status > 0 && <p className="mt-1 text-muted">{t('retryHint')}</p>}
      {fromZatca && (
        <div className="mt-3">
          <p className="mb-1 text-xs font-medium text-muted">{t('zatcaSays')}</p>
          {error.document && <p className="mb-1 text-xs text-muted">{t('document', { document: documentLabel(error.document) })}</p>}
          <ul className="list-disc space-y-1 ps-5">
            {error.messages.map((m, i) => (
              <li key={i}>
                {m.message}
                {m.code && (
                  <span dir="ltr" className="ms-2 text-xs text-muted">
                    ({m.code})
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
