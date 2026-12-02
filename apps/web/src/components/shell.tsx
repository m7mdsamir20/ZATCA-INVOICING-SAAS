'use client';

import * as Dialog from '@radix-ui/react-dialog';
import {
  CircleUserRound,
  BarChart3,
  Building2,
  ClipboardList,
  FileStack,
  FileText,
  FolderKanban,
  Home,
  Languages,
  LifeBuoy,
  LogOut,
  Menu,
  ReceiptText,
  Settings,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { api } from '@/lib/api.client';
import { LOCALE_COOKIE } from '@/i18n/locales';
import { cx } from './ui';

const ICONS: Record<string, LucideIcon> = {
  home: Home,
  invoice: FileText,
  notes: FileStack,
  receipt: ReceiptText,
  customers: Users,
  projects: FolderKanban,
  po: ClipboardList,
  reports: BarChart3,
  settings: Settings,
  support: LifeBuoy,
  companies: Building2,
};

export interface ShellNavItem {
  key: string;
  href: string;
  icon: string;
  group?: string | undefined;
}

interface ShellProps {
  nav: ShellNavItem[];
  /** Company name, or the platform label for platform admins. */
  context: string;
  userName: string;
  roleName: string | null;
  children: ReactNode;
}

export function Shell({ nav, context, userName, roleName, children }: ShellProps) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);

  const sidebar = <Sidebar nav={nav} onNavigate={() => setOpen(false)} />;

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15rem_1fr]">
      <aside className="sticky top-0 hidden h-dvh flex-col border-e border-rule lg:flex">
        <Brand context={context} />
        {sidebar}
      </aside>

      <div className="min-w-0">
        <header className="flex h-14 items-center justify-between gap-3 border-b border-rule bg-paper/90 px-4 backdrop-blur sm:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <Dialog.Root open={open} onOpenChange={setOpen}>
              <Dialog.Trigger asChild>
                <button type="button" className="rounded-md p-2 text-ink hover:bg-ledger-tint lg:hidden" aria-label={t('nav.openMenu')}>
                  <Menu className="size-5" aria-hidden />
                </button>
              </Dialog.Trigger>
              <Dialog.Portal>
                <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/30 lg:hidden" />
                <Dialog.Content className="fixed inset-y-0 start-0 z-50 flex w-72 max-w-[85vw] flex-col bg-paper shadow-xl lg:hidden">
                  <Dialog.Title className="sr-only">{t('nav.mainMenu')}</Dialog.Title>
                  <Dialog.Description className="sr-only">{context}</Dialog.Description>
                  <div className="flex items-start justify-between">
                    <Brand context={context} />
                    <Dialog.Close className="m-3 rounded-md p-2 hover:bg-ledger-tint" aria-label={t('nav.closeMenu')}>
                      <X className="size-5" aria-hidden />
                    </Dialog.Close>
                  </div>
                  {sidebar}
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>
            <span className="truncate text-sm text-muted lg:hidden">{context}</span>
          </div>

          <div className="flex items-center gap-1 sm:gap-3">
            <LocaleSwitch />
            <Link
              href="/account"
              title={t('shell.account')}
              aria-label={t('shell.account')}
              className="flex items-center gap-2 rounded-md px-2 py-1 hover:bg-paper"
            >
              <CircleUserRound className="size-5 text-muted sm:hidden" aria-hidden />
              <span className="hidden text-end leading-tight sm:block">
                <span className="block text-sm font-medium">{userName}</span>
                {roleName && <span className="block text-xs text-muted">{roleName}</span>}
              </span>
            </Link>
            <LogoutButton />
          </div>
        </header>

        <main className="w-full min-w-0 px-4 py-5 sm:px-6">{children}</main>
      </div>
    </div>
  );
}

/** No product name or logo: the sidebar is headed by the company the user works in. */
function Brand({ context }: { context: string }) {
  return (
    <div className="px-5 pb-4 pt-5">
      <div className="line-clamp-2 text-sm font-bold leading-snug text-ledger" title={context}>
        {context}
      </div>
    </div>
  );
}

function Sidebar({ nav, onNavigate }: { nav: ShellNavItem[]; onNavigate: () => void }) {
  const t = useTranslations('nav');
  const pathname = usePathname();
  const isActive = (href: string) => (href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`));

  const items: ReactNode[] = [];
  let lastGroup: string | undefined;
  nav.forEach((item) => {
    if (item.group !== lastGroup && item.group) {
      items.push(
        <li key={`g-${item.group}`} className="px-3 pb-1 pt-4 text-xs text-muted" role="presentation">
          {t(item.group)}
        </li>,
      );
    } else if (lastGroup && !item.group) {
      items.push(<li key={`sep-${item.key}`} className="mx-3 my-2 border-t border-rule" role="presentation" />);
    }
    lastGroup = item.group;
    const Icon = ICONS[item.icon] ?? FileText;
    const active = isActive(item.href);
    items.push(
      <li key={item.key}>
        <Link
          href={item.href}
          onClick={onNavigate}
          aria-current={active ? 'page' : undefined}
          className={cx(
            'relative flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors',
            active ? 'bg-ledger-tint font-semibold text-ledger' : 'text-ink hover:bg-sheet',
          )}
        >
          {active && <span className="absolute inset-y-1.5 start-0 w-[3px] rounded-full bg-ledger" aria-hidden />}
          <Icon className="size-4 shrink-0" aria-hidden />
          <span className="truncate">{t(item.key)}</span>
        </Link>
      </li>,
    );
  });

  return (
    <nav aria-label={t('mainMenu')} className="flex-1 overflow-y-auto px-2 pb-6">
      <ul className="space-y-0.5">{items}</ul>
    </nav>
  );
}

function LocaleSwitch() {
  const t = useTranslations('shell');
  const locale = useLocale();
  const router = useRouter();
  const next = locale === 'ar' ? 'en' : 'ar';
  return (
    <button
      type="button"
      lang={next}
      aria-label={t('languageLabel')}
      onClick={() => {
        document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
        router.refresh();
      }}
      className="flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm text-ink hover:bg-ledger-tint"
    >
      <Languages className="size-4" aria-hidden />
      <span>{t('language')}</span>
    </button>
  );
}

function LogoutButton() {
  const t = useTranslations('auth');
  return (
    <button
      type="button"
      onClick={async () => {
        await api('POST', '/auth/logout').catch(() => undefined);
        // A full load drops every cached server component of the old session.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.assign('/login');
      }}
      className="rounded-md p-2 text-muted hover:bg-ledger-tint hover:text-ink"
      aria-label={t('logout')}
      title={t('logout')}
    >
      <LogOut className="size-4 rtl:-scale-x-100" aria-hidden />
    </button>
  );
}

export { LocaleSwitch };
