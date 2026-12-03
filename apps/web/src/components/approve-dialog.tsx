'use client';

import { useTranslations } from 'next-intl';
import { Modal } from './modal';
import { Button } from './ui';

/** Approval is final (number, signature, sent to ZATCA): always asked once more. */
export function ApproveDialog({
  open,
  onOpenChangeAction,
  onConfirmAction,
  pending,
}: {
  open: boolean;
  onOpenChangeAction: (open: boolean) => void;
  onConfirmAction: () => void;
  pending: boolean;
}) {
  const t = useTranslations('documents');
  return (
    <Modal open={open} onOpenChangeAction={(o) => !pending && onOpenChangeAction(o)} title={t('approveTitle')}>
      <p className="px-5 py-4 text-sm leading-relaxed">{t('approveBody')}</p>
      <div className="flex flex-wrap items-center gap-3 border-t border-rule px-5 py-4">
        <Button onClick={onConfirmAction} disabled={pending}>
          {pending ? t('approving') : t('approveConfirm')}
        </Button>
        <Button variant="secondary" onClick={() => onOpenChangeAction(false)} disabled={pending}>
          {t('cancel')}
        </Button>
      </div>
    </Modal>
  );
}
