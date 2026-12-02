'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

/**
 * A panel that slides in from the end side over the page (UI_PLAN: "جدول + لوحة جانبية"), for
 * short add/edit forms that don't deserve their own page. Focus is trapped and Esc closes it.
 */
export function SidePanel({
  open,
  onOpenChangeAction,
  title,
  description,
  children,
}: {
  open: boolean;
  onOpenChangeAction: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  const t = useTranslations('common');
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChangeAction}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/30" />
        <Dialog.Content
          className="fixed inset-y-0 end-0 z-50 flex w-full max-w-md flex-col border-s border-rule bg-sheet shadow-xl outline-none"
          {...(description ? {} : { 'aria-describedby': undefined })}
        >
          <div className="flex items-center justify-between gap-3 border-b border-rule px-5 py-3">
            <Dialog.Title className="text-base font-semibold">{title}</Dialog.Title>
            <Dialog.Close className="rounded-md p-2 text-muted hover:bg-paper hover:text-ink" aria-label={t('close')}>
              <X className="size-5" aria-hidden />
            </Dialog.Close>
          </div>
          {description && <Dialog.Description className="px-5 pt-4 text-xs leading-relaxed text-muted">{description}</Dialog.Description>}
          <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
