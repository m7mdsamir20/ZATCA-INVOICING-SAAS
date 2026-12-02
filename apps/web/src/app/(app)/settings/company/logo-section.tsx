'use client';

import { LOGO_MAX_BYTES } from '@zatca/shared';
import { ImageUp } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useState, type ChangeEvent } from 'react';
import { ActionButton } from '@/components/action-button';
import { useErrorText } from '@/components/form';
import { api, ApiRequestError } from '@/lib/api.client';

const TYPES = ['image/png', 'image/jpeg'];

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.readAsDataURL(file);
  });
}

/** The company logo shown on printed invoices: preview, upload (PNG/JPEG ≤ 512 KB) and remove. */
export function LogoSection({ updatedAt }: { updatedAt: string | null }) {
  const t = useTranslations('profile');
  const errorText = useErrorText();
  const router = useRouter();
  const inputId = useId();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError(null);
    // Checked again on the server (from the file's own bytes); this just answers faster.
    if (!TYPES.includes(file.type)) return setError('logo.type');
    if (file.size > LOGO_MAX_BYTES) return setError('logo.tooLarge');
    setPending(true);
    try {
      await api('PUT', '/company/logo', { dataUrl: await readAsDataUrl(file) });
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiRequestError ? (err.body.fields?.logo ?? err.body.error) : 'internal');
    }
    setPending(false);
  }

  return (
    <section className="border-b border-rule px-5 py-5">
      <h2 className="mb-1 text-base font-semibold">{t('logo')}</h2>
      <p className="mb-4 max-w-[80ch] text-xs leading-relaxed text-muted">{t('logoHint')}</p>
      <div className="flex flex-wrap items-center gap-5">
        <div className="flex h-24 w-48 items-center justify-center rounded-md border border-dashed border-rule-strong bg-white p-2">
          {updatedAt ? (
            // eslint-disable-next-line @next/next/no-img-element -- private image behind the session, not a static asset
            <img src={`/api/company/logo?v=${encodeURIComponent(updatedAt)}`} alt={t('logoAlt')} className="max-h-full max-w-full object-contain" />
          ) : (
            <span className="text-xs text-muted">{t('logoNone')}</span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label
            htmlFor={inputId}
            aria-disabled={pending}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-rule-strong bg-sheet px-3 text-sm font-medium hover:bg-ledger-tint focus-within:outline-2 focus-within:outline-ledger aria-disabled:pointer-events-none aria-disabled:opacity-60"
          >
            <ImageUp className="size-4" aria-hidden />
            {pending ? t('logoUploading') : updatedAt ? t('logoReplace') : t('logoUpload')}
            <input id={inputId} type="file" accept={TYPES.join(',')} className="sr-only" onChange={onFile} disabled={pending} />
          </label>
          {updatedAt && (
            <ActionButton
              variant="danger"
              label={t('logoRemove')}
              done={t('logoRemoved')}
              confirm={t('logoRemoveConfirm')}
              runAction={async () => {
                await api('DELETE', '/company/logo');
                router.refresh();
              }}
            />
          )}
        </div>
      </div>
      <p role="alert" className="mt-2 min-h-5 text-sm text-st-bad">
        {error ? errorText(error) : null}
      </p>
    </section>
  );
}
