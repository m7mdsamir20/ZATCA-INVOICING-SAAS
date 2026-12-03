'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ADDRESS_FIELDS, AddressSection } from '@/components/address-fields';
import { CheckboxField, Form, formValues, TextField } from '@/components/form';
import { Section, Sheet } from '@/components/ui';
import { api } from '@/lib/api.client';
import type { Branch } from '@/lib/types';

const FIELDS = ['nameAr', 'nameEn', 'crNumber', 'invoicePrefix', 'invoiceNumberStart', ...ADDRESS_FIELDS] as const;

/** The visible number of an invoice: prefix + six-digit sequence (docs/UI_PLAN.md §5). */
const invoiceNumber = (prefix: string, n: number) => `${prefix}-${String(n).padStart(6, '0')}`;

/** Create (no branch) or edit a branch. Branches are deactivated, never deleted. */
export function BranchForm({ branch }: { branch?: Branch }) {
  const t = useTranslations();
  const router = useRouter();
  const [prefix, setPrefix] = useState(branch?.invoicePrefix ?? '');
  const [start, setStart] = useState(String(branch?.invoiceNumberStart ?? 1));
  const cleanPrefix = prefix.trim().toUpperCase();
  const startNumber = Number(start);
  const preview = /^[A-Z0-9]{2,6}$/.test(cleanPrefix) && Number.isInteger(startNumber) && startNumber >= 1 ? invoiceNumber(cleanPrefix, startNumber) : null;

  async function save(data: FormData) {
    const body = { ...formValues(data, FIELDS), isActive: data.get('isActive') === 'on' };
    if (branch) {
      await api('PUT', `/company/branches/${branch.id}`, body);
      router.refresh();
    } else {
      await api<{ id: string }>('POST', '/company/branches', body);
      router.push('/settings/branches');
      router.refresh();
    }
  }

  return (
    <Sheet>
      <Form action={save} submitLabel={branch ? t('common.save') : t('branches.create')} success={branch ? t('common.saved') : undefined}>
        <Section title={t('branches.basics')}>
          <TextField name="nameAr" label={t('branches.nameAr')} required defaultValue={branch?.nameAr ?? ''} />
          <TextField name="nameEn" label={t('branches.nameEn')} required dir="ltr" defaultValue={branch?.nameEn ?? ''} />
          <TextField name="crNumber" label={t('branches.crNumber')} optional inputMode="numeric" maxLength={10} dir="ltr" defaultValue={branch?.crNumber ?? ''} />
          <CheckboxField name="isActive" label={t('branches.isActive')} defaultChecked={branch?.isActive ?? true} />
        </Section>
        <AddressSection defaults={branch ?? {}} />
        <Section title={t('branches.numbering')} hint={
            preview
              ? t.rich('branches.firstNumber', {
                  number: preview,
                  // Keep "RYD-000001" in reading order inside Arabic text.
                  n: (chunks) => (
                    <bdi dir="ltr" className="num font-medium text-ink">
                      {chunks}
                    </bdi>
                  ),
                })
              : undefined
          }>
          <TextField
            name="invoicePrefix"
            label={t('branches.invoicePrefix')}
            hint={t('branches.invoicePrefixHint')}
            required
            dir="ltr"
            maxLength={6}
            autoComplete="off"
            spellCheck={false}
            value={prefix}
            onChange={(e) => setPrefix(e.target.value.toUpperCase())}
          />
          <TextField
            name="invoiceNumberStart"
            label={t('branches.invoiceNumberStart')}
            hint={t('branches.invoiceNumberHint')}
            type="number"
            min={1}
            required
            dir="ltr"
            value={start}
            onChange={(e) => setStart(e.target.value)}
          />
        </Section>
      </Form>
    </Sheet>
  );
}
