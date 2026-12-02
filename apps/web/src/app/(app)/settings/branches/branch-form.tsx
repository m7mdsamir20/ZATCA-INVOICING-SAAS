'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { ADDRESS_FIELDS, AddressSection } from '@/components/address-fields';
import { CheckboxField, Form, formValues, TextField } from '@/components/form';
import { Section, Sheet } from '@/components/ui';
import { api } from '@/lib/api.client';
import type { Branch } from '@/lib/types';

const FIELDS = ['nameAr', 'nameEn', 'crNumber', 'invoiceNumberStart', ...ADDRESS_FIELDS] as const;

/** Create (no branch) or edit a branch. Branches are deactivated, never deleted. */
export function BranchForm({ branch }: { branch?: Branch }) {
  const t = useTranslations();
  const router = useRouter();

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
        <Section title={t('branches.basics')} hint={t('branches.linkLater')}>
          <TextField name="nameAr" label={t('branches.nameAr')} required defaultValue={branch?.nameAr ?? ''} />
          <TextField name="nameEn" label={t('branches.nameEn')} required dir="ltr" defaultValue={branch?.nameEn ?? ''} />
          <TextField name="crNumber" label={t('branches.crNumber')} optional inputMode="numeric" maxLength={10} dir="ltr" defaultValue={branch?.crNumber ?? ''} />
          <div className="hidden sm:block" />
          <CheckboxField name="isActive" label={t('branches.isActive')} defaultChecked={branch?.isActive ?? true} />
        </Section>
        <AddressSection defaults={branch ?? {}} />
        <Section title={t('branches.numbering')} hint={t('branches.invoiceNumberHint')}>
          <TextField name="invoiceNumberStart" label={t('branches.invoiceNumberStart')} type="number" min={1} required dir="ltr" defaultValue={branch?.invoiceNumberStart ?? 1} />
        </Section>
      </Form>
    </Sheet>
  );
}
