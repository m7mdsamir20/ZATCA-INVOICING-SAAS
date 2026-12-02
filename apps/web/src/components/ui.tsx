import Link from 'next/link';
import type { ComponentProps, ReactNode } from 'react';

/** Presentational building blocks shared by every screen (server-safe: no hooks). */

const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ');

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

const buttonBase =
  'inline-flex items-center justify-center gap-2 rounded-md px-4 h-9 text-sm font-medium transition-colors disabled:opacity-55 disabled:cursor-not-allowed whitespace-nowrap';
const buttonVariants: Record<Variant, string> = {
  primary: 'bg-ledger text-white hover:bg-ledger-hover',
  secondary: 'bg-sheet text-ink border border-rule-strong hover:bg-paper',
  ghost: 'text-ledger hover:bg-ledger-tint',
  danger: 'bg-sheet text-st-bad border border-st-bad/40 hover:bg-st-bad/5',
};

export function Button({ variant = 'primary', className, ...props }: ComponentProps<'button'> & { variant?: Variant }) {
  return <button type="button" className={cx(buttonBase, buttonVariants[variant], className)} {...props} />;
}

export function LinkButton({ variant = 'primary', className, ...props }: ComponentProps<typeof Link> & { variant?: Variant }) {
  return <Link className={cx(buttonBase, buttonVariants[variant], className)} {...props} />;
}

export function PageHeader({ title, lead, actions, back }: { title: string; lead?: ReactNode; actions?: ReactNode; back?: { href: string; label: string } }) {
  return (
    <header className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        {back && (
          <Link href={back.href} className="mb-1 inline-block text-xs text-muted hover:text-ledger">
            {back.label}
          </Link>
        )}
        <h1 className="text-xl font-semibold leading-tight">{title}</h1>
        {lead && <p className="mt-1 max-w-[70ch] text-muted">{lead}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/** The white working sheet that sits on the paper background. */
export function Sheet({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx('rounded-md border border-rule bg-sheet', className)}>{children}</div>;
}

/** A form section: title and hint on one side, fields on the other (stacked on small screens). */
export function Section({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <section className="grid gap-x-8 gap-y-4 border-b border-rule px-5 py-6 last:border-b-0 md:grid-cols-[14rem_1fr]">
      <div>
        <h2 className="text-base font-semibold">{title}</h2>
        {hint && <p className="mt-1 text-xs leading-relaxed text-muted">{hint}</p>}
      </div>
      <div className="grid content-start gap-4 sm:grid-cols-2">{children}</div>
    </section>
  );
}

export function Table({ children }: { children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">{children}</table>
    </div>
  );
}

export function Th({ children, className }: { children?: ReactNode; className?: string }) {
  return (
    <th scope="col" className={cx('border-b border-rule-strong bg-paper/60 px-4 py-2.5 text-start text-xs font-semibold text-muted', className)}>
      {children}
    </th>
  );
}

export function Td({ children, className }: { children?: ReactNode; className?: string }) {
  return <td className={cx('border-b border-rule px-4 py-3 align-middle', className)}>{children}</td>;
}

export function EmptyState({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-4 px-6 py-14 text-center text-muted">
      <p className="max-w-[48ch]">{children}</p>
      {action}
    </div>
  );
}

export type Tone = 'draft' | 'pending' | 'ok' | 'info' | 'bad';
const toneClass: Record<Tone, string> = {
  draft: 'text-st-draft',
  pending: 'text-st-pending',
  ok: 'text-st-ok',
  info: 'text-st-info',
  bad: 'text-st-bad',
};

/** Status stamp — reserved for record / ZATCA states. */
export function Stamp({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={cx('stamp', toneClass[tone])}>{children}</span>;
}

/** Read-only label/value pair for detail pages. */
export function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-0.5 font-medium">{children}</dd>
    </div>
  );
}

export { cx };
