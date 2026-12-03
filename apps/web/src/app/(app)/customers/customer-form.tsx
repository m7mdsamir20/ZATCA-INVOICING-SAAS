'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ADDRESS_FIELDS, AddressSection } from '@/components/address-fields';
import { Form, formValues, SelectField, TextField } from '@/components/form';
import { Section, Sheet } from '@/components/ui';
import { api } from '@/lib/api.client';
import type { Customer, CustomerType } from '@/lib/types';

const FIELDS = ['type', 'nameAr', 'nameEn', 'vatNumber', 'crNumber', 'otherId', 'phone', 'email', 'website', 'notes', ...ADDRESS_FIELDS] as const;

/** New customer (no `customer`) or edit (APEX P5 fields, docs/UI_PLAN.md §3.5). */
export function CustomerForm({ customer }: { customer?: Customer }) {
  const t = useTranslations();
  const router = useRouter();
  const [type, setType] = useState<CustomerType>(customer?.type ?? 'COMPANY');
  const v = (k: keyof Customer) => (customer?.[k] as string | null | undefined) ?? '';

  async function save(data: FormData) {
    const body = formValues(data, FIELDS);
    if (customer) {
      await api('PUT', `/customers/${customer.id}`, body);
      router.push(`/customers/${customer.id}`);
    } else {
      const { id } = await api<{ id: string }>('POST', '/customers', body);
      router.push(`/customers/${id}`);
    }
    router.refresh();
  }

  return (
    <Sheet>
      <Form action={save} submitLabel={customer ? t('common.save') : t('customers.create')}>
        <Section title={t('customers.identity')}>
          <SelectField
            name="type"
            label={t('customers.type')}
            value={type}
            onValueChange={(v) => setType(v as CustomerType)}
            options={(['COMPANY', 'INDIVIDUAL'] as const).map((x) => ({ value: x, label: t(`customers.types.${x}`) }))}
          />
          <TextField name="nameAr" label={t('customers.nameAr')} required defaultValue={v('nameAr')} />
          <TextField name="nameEn" label={t('customers.nameEn')} required dir="ltr" defaultValue={v('nameEn')} />
          <TextField
            name="vatNumber"
            label={t('customers.vatNumber')}
            required={type === 'COMPANY'}
            optional={type !== 'COMPANY'}
            inputMode="numeric"
            maxLength={15}
            dir="ltr"
            hint={t('customers.vatHint')}
            defaultValue={v('vatNumber')}
          />
          <TextField name="crNumber" label={t('customers.crNumber')} optional inputMode="numeric" maxLength={10} dir="ltr" defaultValue={v('crNumber')} />
          <TextField name="otherId" label={t('customers.otherId')} optional maxLength={40} dir="ltr" defaultValue={v('otherId')} />
        </Section>
        <Section title={t('customers.contact')}>
          <TextField name="phone" label={t('customers.phone')} optional type="tel" inputMode="tel" dir="ltr" placeholder="05XXXXXXXX" defaultValue={v('phone')} />
          <TextField name="email" label={t('customers.email')} optional type="email" dir="ltr" defaultValue={v('email')} />
          <TextField name="website" label={t('customers.website')} optional dir="ltr" defaultValue={v('website')} />
        </Section>
        <AddressSection defaults={customer ?? {}} />
        <Section title={t('customers.notes')}>
          <div className="col-span-full">
            <label htmlFor="customer-notes" className="sr-only">
              {t('customers.notes')}
            </label>
            <textarea
              id="customer-notes"
              name="notes"
              rows={3}
              maxLength={2000}
              defaultValue={v('notes')}
              className="block w-full rounded-md border border-rule-strong bg-sheet px-3 py-2 text-sm"
            />
          </div>
        </Section>
      </Form>
    </Sheet>
  );
}
