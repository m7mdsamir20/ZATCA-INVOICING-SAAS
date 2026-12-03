'use client';

import { Eye, EyeOff } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { createContext, useContext, useId, useState, type ComponentProps, type SubmitEvent, type ReactNode } from 'react';
import { ApiRequestError } from '@/lib/api.client';
import { Select, type SelectOption } from './select';
import { Button, cx } from './ui';

/**
 * Forms post to the API and show its answer. The API is the validator of record (Zod on the
 * server); field errors come back as message keys and are rendered next to their inputs.
 */

const FieldErrors = createContext<Record<string, string>>({});

export function useErrorText() {
  const t = useTranslations('errors');
  return (key: string) => (t.has(key) ? t(key) : t('invalid'));
}

export function Form({
  action,
  children,
  className,
  submitLabel,
  success,
  footer,
  id,
}: {
  id?: string;
  /** Runs on submit. Throwing an ApiRequestError shows its messages; returning keeps the form. */
  action: (data: FormData) => Promise<void>;
  children: ReactNode;
  className?: string;
  submitLabel?: string;
  /** Shown after a successful action that stays on the page. */
  success?: string;
  footer?: ReactNode;
}) {
  const t = useTranslations();
  const errorText = useErrorText();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [done, setDone] = useState(false);

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setFields({});
    setDone(false);
    try {
      await action(new FormData(event.currentTarget));
      setDone(true);
    } catch (err) {
      const body = err instanceof ApiRequestError ? err.body : { error: 'internal' };
      setError(body.error);
      setFields(body.fields ?? {});
    } finally {
      setPending(false);
    }
  }

  return (
    <form id={id} onSubmit={onSubmit} noValidate className={className}>
      <FieldErrors.Provider value={fields}>{children}</FieldErrors.Provider>
      <div className="flex flex-wrap items-center gap-3 border-t border-rule px-5 py-4">
        <Button type="submit" disabled={pending}>
          {pending ? t('common.saving') : (submitLabel ?? t('common.save'))}
        </Button>
        {footer}
        <p role="status" aria-live="polite" className="text-sm">
          {error && <span className="text-st-bad">{errorText(error === 'validation' ? 'validation' : error)}</span>}
          {done && success && <span className="text-st-ok">{success}</span>}
        </p>
      </div>
    </form>
  );
}

/** The API's error key for one field (e.g. `lines.0.quantity`), for inputs built outside these helpers. */
export function useFieldError(name: string): string | undefined {
  return useContext(FieldErrors)[name];
}

function useField(name: string) {
  const id = useId();
  const error = useContext(FieldErrors)[name];
  return { id, error, describedBy: error ? `${id}-error` : undefined };
}

const inputClass =
  'block w-full h-9 rounded-md border border-rule-strong bg-sheet px-3 text-sm text-ink placeholder:text-muted/70 aria-[invalid=true]:border-st-bad disabled:bg-paper disabled:text-muted';

function Label({ htmlFor, label, optional }: { htmlFor: string; label: string; optional?: boolean }) {
  const t = useTranslations('common');
  return (
    <label htmlFor={htmlFor} className="mb-1 block text-xs font-medium text-ink">
      {label}
      {optional && <span className="ms-1 font-normal text-muted">({t('optional')})</span>}
    </label>
  );
}

function Message({ id, error, hint }: { id: string; error?: string | undefined; hint?: ReactNode }) {
  const errorText = useErrorText();
  if (error) {
    return (
      <p id={`${id}-error`} className="mt-1 text-xs text-st-bad">
        {errorText(error)}
      </p>
    );
  }
  return hint ? <p className="mt-1 text-xs text-muted">{hint}</p> : null;
}

export function TextField({
  name,
  label,
  hint,
  optional,
  wide,
  ...input
}: Omit<ComponentProps<'input'>, 'name'> & { name: string; label: string; hint?: ReactNode; optional?: boolean; wide?: boolean }) {
  const { id, error, describedBy } = useField(name);
  return (
    <div className={cx(wide && 'sm:col-span-2')}>
      <Label htmlFor={id} label={label} optional={optional ?? false} />
      <input id={id} name={name} aria-invalid={error ? true : undefined} aria-describedby={describedBy} className={inputClass} {...input} />
      <Message id={id} error={error} hint={hint} />
    </div>
  );
}

/**
 * Password input with a show/hide toggle — the person setting a password for someone else needs
 * to read what they typed before passing it on.
 */
export function PasswordField({
  name,
  label,
  hint,
  autoComplete = 'new-password',
  ...input
}: Omit<ComponentProps<'input'>, 'name' | 'type'> & { name: string; label: string; hint?: ReactNode }) {
  const t = useTranslations('password');
  const { id, error, describedBy } = useField(name);
  const [visible, setVisible] = useState(false);
  return (
    <div>
      <Label htmlFor={id} label={label} />
      <div className="relative">
        <input
          id={id}
          name={name}
          type={visible ? 'text' : 'password'}
          dir="ltr"
          autoComplete={autoComplete}
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cx(inputClass, 'pe-10')}
          {...input}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? t('hide') : t('show')}
          aria-pressed={visible}
          className="absolute inset-y-0 end-0 flex w-9 items-center justify-center rounded-e-md text-muted hover:text-ledger"
        >
          {visible ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
        </button>
      </div>
      <Message id={id} error={error} hint={hint} />
    </div>
  );
}

/** A labelled select in the app's own style (see ./select.tsx); never a browser <select>. */
export function SelectField({
  name,
  label,
  hint,
  options,
  ...select
}: {
  name: string;
  label: string;
  hint?: ReactNode;
  options: SelectOption[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
}) {
  const { id, error, describedBy } = useField(name);
  return (
    <div>
      <Label htmlFor={id} label={label} />
      <Select id={id} name={name} options={options} invalid={!!error} describedBy={describedBy} {...select} />
      <Message id={id} error={error} hint={hint} />
    </div>
  );
}

export function CheckboxField({ name, label, ...input }: Omit<ComponentProps<'input'>, 'name' | 'type'> & { name: string; label: string }) {
  const { id } = useField(name);
  return (
    <div className="flex h-10 items-center gap-2 self-end">
      <input id={id} type="checkbox" name={name} className="size-4 accent-ledger" {...input} />
      <label htmlFor={id} className="text-sm">
        {label}
      </label>
    </div>
  );
}

/** A group of checkboxes sharing one name; read with formData.getAll(name). */
export function CheckboxGroup({
  name,
  legend,
  hint,
  options,
  defaultValue = [],
  disabled,
}: {
  name: string;
  legend: string;
  hint?: ReactNode;
  options: { value: string; label: string }[];
  defaultValue?: string[];
  disabled?: boolean;
}) {
  const { id, error, describedBy } = useField(name);
  return (
    <fieldset className="col-span-full" aria-describedby={describedBy} disabled={disabled}>
      <legend className="mb-2 text-xs font-medium">{legend}</legend>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {options.map((o) => (
          <label key={o.value} className="flex items-start gap-2 rounded-md border border-rule px-3 py-2 has-[:checked]:border-ledger has-[:checked]:bg-ledger-tint">
            <input type="checkbox" name={name} value={o.value} defaultChecked={defaultValue.includes(o.value)} className="mt-1 size-4 shrink-0 accent-ledger" />
            <span className="text-sm">{o.label}</span>
          </label>
        ))}
      </div>
      <Message id={id} error={error} hint={hint} />
    </fieldset>
  );
}

/** FormData → plain object of strings (checkbox groups must be read separately with getAll). */
export function formValues(data: FormData, names: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of names) out[name] = String(data.get(name) ?? '');
  return out;
}
