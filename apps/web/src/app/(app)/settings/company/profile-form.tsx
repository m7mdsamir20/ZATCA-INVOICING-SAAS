'use client';

import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { ADDRESS_FIELDS, AddressSection } from '@/components/address-fields';
import { Form, formValues, TextField } from '@/components/form';
import { Detail, Section, Sheet } from '@/components/ui';
import { api } from '@/lib/api.client';
import { formatDate, isoDate } from '@/lib/format';
import type { CompanyProfile } from '@/lib/types';
import { LogoSection } from './logo-section';

const FIELDS = ['nameAr', 'nameEn', 'crNumber', 'otherId', 'phone', 'email', 'website', 'phase1StartDate', 'phase2StartDate', ...ADDRESS_FIELDS] as const;

export function ProfileForm({ profile }: { profile: CompanyProfile }) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();

  async function save(data: FormData) {
    await api('PUT', '/company/profile', formValues(data, FIELDS));
    router.refresh();
  }

  return (
    <Sheet>
      {/* Saved on its own (upload / remove), not with the form below. */}
      <LogoSection updatedAt={profile.logoUpdatedAt} />
      <Form action={save} success={t('common.saved')}>
        <Section title={t('profile.identity')}>
          <TextField name="nameAr" label={t('profile.nameAr')} required defaultValue={profile.nameAr} />
          <TextField name="nameEn" label={t('profile.nameEn')} required dir="ltr" defaultValue={profile.nameEn} />
          <TextField name="vatNumber" label={t('profile.vatNumber')} value={profile.vatNumber} readOnly disabled dir="ltr" hint={t('profile.vatLocked')} />
          <TextField name="crNumber" label={t('profile.crNumber')} required inputMode="numeric" maxLength={10} dir="ltr" defaultValue={profile.crNumber} />
          <TextField name="otherId" label={t('profile.otherId')} optional dir="ltr" defaultValue={profile.otherId ?? ''} />
        </Section>
        <Section title={t('profile.contact')}>
          <TextField name="phone" label={t('profile.phone')} optional type="tel" dir="ltr" defaultValue={profile.phone ?? ''} />
          <TextField name="email" label={t('profile.email')} optional type="email" dir="ltr" defaultValue={profile.email ?? ''} />
          <TextField name="website" label={t('profile.website')} optional dir="ltr" wide defaultValue={profile.website ?? ''} />
        </Section>
        <AddressSection defaults={profile} />
        <Section title={t('profile.phases')}>
          <TextField name="phase1StartDate" label={t('profile.phase1StartDate')} optional type="date" defaultValue={isoDate(profile.phase1StartDate)} />
          <TextField name="phase2StartDate" label={t('profile.phase2StartDate')} optional type="date" defaultValue={isoDate(profile.phase2StartDate)} />
        </Section>
        <Section title={t('profile.subscription')}>
          <dl className="sm:col-span-2">
            <Detail label={t('companies.subscription')}>
              {t('profile.subscriptionPeriod', {
                start: formatDate(profile.subscriptionStart, locale),
                end: formatDate(profile.subscriptionEnd, locale),
              })}
            </Detail>
          </dl>
        </Section>
      </Form>
    </Sheet>
  );
}
