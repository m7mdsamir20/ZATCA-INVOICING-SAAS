import { ChevronRight } from 'lucide-react';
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

/**
 * Page title row. With `back`, the parent page and the title sit on ONE line as a breadcrumb
 * ("الشركات › شركة جديدة") — never a small link stacked above the title.
 * `level="h2"` is for pages nested under a section that already has an h1 (settings tabs).
 */
export function PageHeader({
  title,
  lead,
  actions,
  back,
  badge,
  level = 'h1',
}: {
  title: string;
  lead?: ReactNode;
  actions?: ReactNode;
  back?: { href: string; label: string };
  badge?: ReactNode;
  level?: 'h1' | 'h2';
}) {
  const Heading = level;
  const size = level === 'h1' ? 'text-xl' : 'text-lg';
  return (
    <header className="mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <div className={cx('flex flex-wrap items-center gap-x-2 gap-y-1 leading-tight', size)}>
          {back && (
            <>
              <Link href={back.href} className="text-muted hover:text-ledger hover:underline">
                {back.label}
              </Link>
              <ChevronRight aria-hidden className="size-4 shrink-0 text-rule-strong rtl:rotate-180" />
            </>
          )}
          <Heading className="font-semibold">{title}</Heading>
          {badge}
        </div>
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

/**
 * A form section: the title (and optional hint) on its own line, the fields in a full-width grid
 * underneath. Fields fill 1 → 2 → 3 → 4 columns as the screen widens; use `col-span-full` for
 * anything that should take the whole row (checkbox groups, notes).
 */
export function Section({
  title,
  hint,
  narrow,
  children,
}: {
  title?: string;
  hint?: ReactNode;
  /** One field per row — for forms inside a side panel, where the screen-width grid would be cramped. */
  narrow?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="border-b border-rule px-5 py-5 last:border-b-0">
      {title && <h2 className="mb-4 text-base font-semibold">{title}</h2>}
      {hint && <p className="-mt-3 mb-4 max-w-[80ch] text-xs leading-relaxed text-muted">{hint}</p>}
      <div className={cx('grid content-start gap-x-5 gap-y-4', !narrow && 'sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4')}>{children}</div>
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

type CellProps = {
  children?: ReactNode;
  className?: string;
  /** Numeric column (counts, amounts, dates, VAT numbers): centred in both languages, tabular digits. */
  num?: boolean;
};

export function Th({ children, className, num }: CellProps) {
  return (
    <th
      scope="col"
      className={cx('border-b border-rule-strong bg-paper/60 px-4 py-2.5 text-xs font-semibold text-muted', num ? 'text-center' : 'text-start', className)}
    >
      {children}
    </th>
  );
}

export function Td({ children, className, num }: CellProps) {
  return <td className={cx('border-b border-rule px-4 py-3 align-middle', num && 'num text-center', className)}>{children}</td>;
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
