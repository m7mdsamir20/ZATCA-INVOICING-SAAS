'use client';

import { useState } from 'react';
import { ApiRequestError } from '@/lib/api.client';
import { useErrorText } from './form';
import { Button } from './ui';

/** A one-click action (resend invite, send reset link…) that reports its own outcome inline. */
export function ActionButton({
  label,
  done,
  runAction,
  variant = 'ghost',
  confirm,
}: {
  label: string;
  done: string;
  runAction: () => Promise<unknown>;
  variant?: 'ghost' | 'secondary' | 'danger';
  /** When set, asks before running (for destructive actions). */
  confirm?: string;
}) {
  const errorText = useErrorText();
  const [state, setState] = useState<{ kind: 'idle' | 'pending' | 'done' } | { kind: 'error'; key: string }>({ kind: 'idle' });

  async function onClick() {
    if (confirm && !window.confirm(confirm)) return;
    setState({ kind: 'pending' });
    try {
      await runAction();
      setState({ kind: 'done' });
    } catch (err) {
      setState({ kind: 'error', key: err instanceof ApiRequestError ? err.body.error : 'internal' });
    }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button variant={variant} onClick={onClick} disabled={state.kind === 'pending'} className="h-8 px-3">
        {label}
      </Button>
      <span role="status" aria-live="polite" className="text-xs">
        {state.kind === 'done' && <span className="text-st-ok">{done}</span>}
        {state.kind === 'error' && <span className="text-st-bad">{errorText(state.key)}</span>}
      </span>
    </span>
  );
}
