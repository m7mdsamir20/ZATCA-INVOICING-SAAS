'use client';

import { CheckCheck, FileDown, Printer, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { api, ApiRequestError } from '@/lib/api.client';
import { ApproveDialog } from './approve-dialog';
import { useErrorText } from './form';
import { Button } from './ui';

/** Approve and delete for a draft; the outcome (or the API's reason for refusing) shows inline. */
export function DraftActions({ id, listHref, canApprove, canDelete, initialError }: { id: string; listHref: string; canApprove: boolean; canDelete: boolean; initialError?: string | undefined }) {
  const t = useTranslations('documents');
  const tc = useTranslations('common');
  const errorText = useErrorText();
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | undefined>(initialError);

  async function run(action: () => Promise<unknown>, after: () => void) {
    setPending(true);
    setError(undefined);
    try {
      await action();
      after();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.body.error : 'internal');
    } finally {
      setPending(false);
      setConfirming(false);
    }
  }

  return (
    <>
      {canDelete && (
        <Button
          variant="danger"
          disabled={pending}
          onClick={() => {
            if (window.confirm(t('deleteConfirm'))) void run(() => api('DELETE', `/documents/${id}`), () => (router.push(listHref), router.refresh()));
          }}
        >
          <Trash2 className="size-4" aria-hidden />
          {tc('delete')}
        </Button>
      )}
      {canApprove && (
        <Button disabled={pending} onClick={() => setConfirming(true)}>
          <CheckCheck className="size-4" aria-hidden />
          {t('approve')}
        </Button>
      )}
      {error && (
        <p role="alert" className="basis-full text-sm text-st-bad">
          {errorText(error)}
        </p>
      )}
      <ApproveDialog
        open={confirming}
        onOpenChangeAction={setConfirming}
        pending={pending}
        onConfirmAction={() => void run(() => api('POST', `/documents/${id}/approve`), () => router.refresh())}
      />
    </>
  );
}

/**
 * Print and PDF for an issued document. The PDF is fetched first so a refusal (busy, too many) is
 * shown here in the user's language instead of raw JSON in a new tab.
 */
export function PrintActions({ id }: { id: string }) {
  const t = useTranslations('documents');
  const errorText = useErrorText();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | undefined>();

  async function fetchPdf(): Promise<{ url: string; name: string }> {
    const res = await fetch(`/api/documents/${id}/pdf`, { credentials: 'same-origin', cache: 'no-store' });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
      throw new Error(typeof body?.error === 'string' && body.error.includes('.') ? body.error : 'internal');
    }
    const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? 'document.pdf';
    return { url: URL.createObjectURL(await res.blob()), name };
  }

  async function run(open: (file: { url: string; name: string }) => void, onError?: () => void) {
    setPending(true);
    setError(undefined);
    try {
      const file = await fetchPdf();
      open(file);
      setTimeout(() => URL.revokeObjectURL(file.url), 60_000);
    } catch (err) {
      onError?.();
      setError(err instanceof Error ? err.message : 'internal');
    } finally {
      setPending(false);
    }
  }

  function print() {
    // The tab opens inside the click, so the browser does not treat it as a pop-up.
    const tab = window.open('', '_blank');
    void run(
      ({ url }) => {
        if (tab) tab.location.href = url;
        else window.location.href = url;
      },
      () => tab?.close(),
    );
  }

  function download() {
    void run(({ url, name }) => {
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
    });
  }

  return (
    <>
      <Button variant="secondary" disabled={pending} onClick={print}>
        <Printer className="size-4" aria-hidden />
        {t('print')}
      </Button>
      <Button variant="secondary" disabled={pending} onClick={download}>
        <FileDown className="size-4" aria-hidden />
        {t('pdf')}
      </Button>
      {error && (
        <p role="alert" className="basis-full text-sm text-st-bad">
          {errorText(error)}
        </p>
      )}
    </>
  );
}
