'use client';

import { Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { CheckboxField, Form, TextField } from '@/components/form';
import { SidePanel } from '@/components/side-panel';
import { Button, EmptyState, Section, Sheet, Stamp, Table, Td, Th } from '@/components/ui';
import { api } from '@/lib/api.client';
import type { BankAccount } from '@/lib/types';

/** "SA0380000000608010167519" → "SA03 8000 0000 6080 1016 7519" for reading. */
const groupIban = (iban: string) => iban.replace(/(.{4})(?=.)/g, '$1 ');

/** Table of the company's bank accounts; adding and editing happen in a side panel. */
export function BankAccounts({ accounts }: { accounts: BankAccount[] }) {
  const t = useTranslations('bankAccounts');
  const tc = useTranslations('common');
  // undefined = closed, null = new account, otherwise the account being edited.
  const [editing, setEditing] = useState<BankAccount | null | undefined>(undefined);

  const newButton = (
    <Button onClick={() => setEditing(null)}>
      <Plus className="size-4" aria-hidden />
      {t('new')}
    </Button>
  );

  return (
    <Sheet>
      <div className="flex items-center justify-between gap-3 border-b border-rule px-5 py-3">
        <div>
          <h2 className="text-base font-semibold">{t('title')}</h2>
          <p className="mt-0.5 text-xs text-muted">{t('hint')}</p>
        </div>
        {accounts.length > 0 && newButton}
      </div>
      {accounts.length === 0 ? (
        <EmptyState action={newButton}>{t('empty')}</EmptyState>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>{t('bankName')}</Th>
              <Th>{t('accountName')}</Th>
              <Th>{t('iban')}</Th>
              <Th>{t('accountNumber')}</Th>
              <Th>{t('status')}</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {accounts.map((account) => (
              <tr key={account.id} className="hover:bg-paper/70">
                <Td className="font-medium">{account.bankName}</Td>
                <Td>{account.accountName}</Td>
                <Td>
                  <span dir="ltr" className="num whitespace-nowrap">
                    {groupIban(account.iban)}
                  </span>
                </Td>
                <Td>{account.accountNumber ? <span dir="ltr" className="num">{account.accountNumber}</span> : '—'}</Td>
                <Td>
                  <Stamp tone={account.isActive ? 'ok' : 'draft'}>{t(account.isActive ? 'active' : 'inactive')}</Stamp>
                </Td>
                <Td className="text-end">
                  <Button variant="ghost" className="h-8 px-3" onClick={() => setEditing(account)}>
                    {tc('edit')}
                  </Button>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}

      <SidePanel
        open={editing !== undefined}
        onOpenChangeAction={(open) => !open && setEditing(undefined)}
        title={editing ? t('edit') : t('new')}
      >
        {editing !== undefined && <BankAccountForm account={editing} onSavedAction={() => setEditing(undefined)} />}
      </SidePanel>
    </Sheet>
  );
}

function BankAccountForm({ account, onSavedAction }: { account: BankAccount | null; onSavedAction: () => void }) {
  const t = useTranslations();
  const router = useRouter();

  async function save(data: FormData) {
    const body = {
      bankName: String(data.get('bankName') ?? ''),
      accountName: String(data.get('accountName') ?? ''),
      iban: String(data.get('iban') ?? ''),
      accountNumber: String(data.get('accountNumber') ?? ''),
      isActive: data.get('isActive') === 'on',
    };
    if (account) await api('PUT', `/company/bank-accounts/${account.id}`, body);
    else await api('POST', '/company/bank-accounts', body);
    onSavedAction();
    router.refresh();
  }

  return (
    <Form action={save} submitLabel={account ? t('common.save') : t('bankAccounts.create')}>
      <Section narrow>
        <TextField name="bankName" label={t('bankAccounts.bankName')} required defaultValue={account?.bankName ?? ''} />
        <TextField name="accountName" label={t('bankAccounts.accountName')} required defaultValue={account?.accountName ?? ''} />
        <TextField
          name="iban"
          label={t('bankAccounts.iban')}
          required
          dir="ltr"
          autoComplete="off"
          spellCheck={false}
          placeholder="SA00 0000 0000 0000 0000 0000"
          hint={t('bankAccounts.ibanHint')}
          defaultValue={account ? groupIban(account.iban) : ''}
        />
        <TextField name="accountNumber" label={t('bankAccounts.accountNumber')} optional dir="ltr" autoComplete="off" defaultValue={account?.accountNumber ?? ''} />
        <CheckboxField name="isActive" label={t('bankAccounts.isActive')} defaultChecked={account?.isActive ?? true} />
      </Section>
    </Form>
  );
}
