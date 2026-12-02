'use client';

import { useTranslations } from 'next-intl';
import { TextField } from './form';
import { Section } from './ui';

export const ADDRESS_FIELDS = ['city', 'cityEn', 'region', 'regionEn', 'district', 'street', 'streetEn', 'buildingNumber', 'postalCode'] as const;
type Address = Partial<Record<(typeof ADDRESS_FIELDS)[number], string | null>>;

/** Saudi national address, as printed on invoices (Arabic first, English variants beside). */
export function AddressSection({ defaults = {} }: { defaults?: Address }) {
  const t = useTranslations();
  const v = (k: keyof Address) => defaults[k] ?? '';
  return (
    <Section title={t('profile.address')}>
      <TextField name="city" label={t('address.city')} required defaultValue={v('city')} />
      <TextField name="cityEn" label={t('address.cityEn')} optional dir="ltr" defaultValue={v('cityEn')} />
      <TextField name="region" label={t('address.region')} optional defaultValue={v('region')} />
      <TextField name="regionEn" label={t('address.regionEn')} optional dir="ltr" defaultValue={v('regionEn')} />
      <TextField name="district" label={t('address.district')} optional defaultValue={v('district')} />
      <div className="hidden sm:block" />
      <TextField name="street" label={t('address.street')} optional defaultValue={v('street')} />
      <TextField name="streetEn" label={t('address.streetEn')} optional dir="ltr" defaultValue={v('streetEn')} />
      <TextField name="buildingNumber" label={t('address.buildingNumber')} optional inputMode="numeric" maxLength={4} dir="ltr" defaultValue={v('buildingNumber')} />
      <TextField name="postalCode" label={t('address.postalCode')} optional inputMode="numeric" maxLength={5} dir="ltr" defaultValue={v('postalCode')} />
    </Section>
  );
}
