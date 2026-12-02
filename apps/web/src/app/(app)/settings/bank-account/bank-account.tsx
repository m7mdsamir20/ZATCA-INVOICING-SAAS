'use client';

import { Pencil, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { Form, TextField } from '@/components/form';
import { Modal } from '@/components/modal';
import { Button, Detail, EmptyState, Section, Sheet } from '@/components/ui';
import { api } from '@/lib/api.client';
import { formatDate } from '@/lib/format';
import type { BankAccount } from '@/lib/types';

/** "SA0380000000608010167519" → "SA03 8000 0000 6080 1016 7519" for reading. */
const groupIban = (iban: string) => iban.replace(/(.{4})(?=.)/g, '$1 ');

/**
 * The company's one bank account. The button opens the same details in a modal to edit them;
 * there is never a second account.
 */
export function BankAccountCard({ account }: { account: BankAccount | null }) {
  const t = useTranslations('bankAccount');
  const tc = useTranslations('common');
  const locale = useLocale();
  const [editing, setEditing] = useState(false);

  const button = (
    <Button variant={account ? 'ghost' : 'primary'} onClick={() => setEditing(true)}>
      {account ? <Pencil className="size-4" aria-hidden /> : <Plus className="size-4" aria-hidden />}
      {account ? tc('edit') : t('add')}
    </Button>
  );

  return (
    <Sheet>
      <div className="flex items-center justify-between gap-3 border-b border-rule px-5 py-3">
        <div>
          <h2 className="text-base font-semibold">{t('title')}</h2>
          <p className="mt-0.5 text-xs text-muted">{t('hint')}</p>
        </div>
        {account && button}
      </div>
      {account ? (
        <>
          <dl className="grid gap-5 px-5 py-5 sm:grid-cols-2 lg:grid-cols-4">
            <Detail label={t('bankName')}>{account.bankName}</Detail>
            <Detail label={t('accountName')}>{account.accountName}</Detail>
            <Detail label={t('iban')}>
              <span dir="ltr" className="num whitespace-nowrap">
                {groupIban(account.iban)}
              </span>
            </Detail>
            <Detail label={t('accountNumber')}>
              {account.accountNumber ? (
                <span dir="ltr" className="num">
                  {account.accountNumber}
                </span>
              ) : (
                '—'
              )}
            </Detail>
          </dl>
          <p className="border-t border-rule px-5 py-2 text-xs text-muted">
            {t('lastUpdated', { date: formatDate(account.updatedAt, locale) })}
          </p>
        </>
      ) : (
        <EmptyState action={button}>{t('empty')}</EmptyState>
      )}

      <Modal open={editing} onOpenChangeAction={setEditing} title={account ? t('edit') : t('add')}>
        {editing && <BankAccountForm account={account} onSavedAction={() => setEditing(false)} />}
      </Modal>
    </Sheet>
  );
}

function BankAccountForm({ account, onSavedAction }: { account: BankAccount | null; onSavedAction: () => void }) {
  const t = useTranslations();
  const router = useRouter();

  async function save(data: FormData) {
    await api('PUT', '/company/bank-account', {
      bankName: String(data.get('bankName') ?? ''),
      accountName: String(data.get('accountName') ?? ''),
      iban: String(data.get('iban') ?? ''),
      accountNumber: String(data.get('accountNumber') ?? ''),
    });
    onSavedAction();
    router.refresh();
  }

  return (
    <Form action={save} submitLabel={t('common.save')}>
      <Section narrow>
        <TextField name="bankName" label={t('bankAccount.bankName')} required defaultValue={account?.bankName ?? ''} />
        <TextField name="accountName" label={t('bankAccount.accountName')} required defaultValue={account?.accountName ?? ''} />
        <TextField
          name="iban"
          label={t('bankAccount.iban')}
          required
          dir="ltr"
          autoComplete="off"
          spellCheck={false}
          placeholder="SA00 0000 0000 0000 0000 0000"
          hint={t('bankAccount.ibanHint')}
          defaultValue={account ? groupIban(account.iban) : ''}
        />
        <TextField
          name="accountNumber"
          label={t('bankAccount.accountNumber')}
          optional
          dir="ltr"
          autoComplete="off"
          defaultValue={account?.accountNumber ?? ''}
        />
      </Section>
    </Form>
  );
}
