'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Form, PasswordField, TextField } from '@/components/form';
import { Section, Sheet } from '@/components/ui';
import { api } from '@/lib/api.client';

const today = () => new Date().toISOString().slice(0, 10);
const nextYear = () => {
  const d = new Date();
  d.setFullYear(d.getFullYear() + 1);
  return d.toISOString().slice(0, 10);
};

export function NewCompanyForm() {
  const t = useTranslations('companies');
  const router = useRouter();

  async function create(data: FormData) {
    const v = (name: string) => String(data.get(name) ?? '');
    const { id } = await api<{ id: string }>('POST', '/platform/companies', {
      nameAr: v('nameAr'),
      nameEn: v('nameEn'),
      vatNumber: v('vatNumber'),
      crNumber: v('crNumber'),
      subscriptionStart: v('subscriptionStart'),
      subscriptionEnd: v('subscriptionEnd'),
      manager: {
        name: v('manager.name'),
        username: v('manager.username'),
        password: v('manager.password'),
        email: v('manager.email'),
        phone: v('manager.phone'),
      },
    });
    router.push(`/platform/companies/${id}?created=1`);
  }

  return (
    <Sheet>
      <Form action={create} submitLabel={t('create')}>
        <Section title={t('companySection')}>
          <TextField name="nameAr" label={t('nameAr')} required dir="rtl" />
          <TextField name="nameEn" label={t('nameEn')} required dir="ltr" />
          <TextField name="vatNumber" label={t('vatNumber')} required inputMode="numeric" maxLength={15} dir="ltr" placeholder="3XXXXXXXXXXXXX3" />
          <TextField name="crNumber" label={t('crNumber')} required inputMode="numeric" maxLength={10} dir="ltr" />
          <TextField name="subscriptionStart" label={t('subscriptionStart')} type="date" required defaultValue={today()} />
          <TextField name="subscriptionEnd" label={t('subscriptionEnd')} type="date" required defaultValue={nextYear()} />
        </Section>
        <Section title={t('managerSection')} hint={t('managerHint')}>
          <TextField name="manager.name" label={t('managerName')} required />
          <TextField name="manager.username" label={t('managerUsername')} required dir="ltr" autoComplete="off" />
          <PasswordField name="manager.password" label={t('managerPassword')} required minLength={10} />
          <TextField name="manager.email" label={t('managerEmail')} type="email" optional dir="ltr" autoComplete="off" />
          <TextField name="manager.phone" label={t('managerPhone')} type="tel" dir="ltr" optional placeholder="05XXXXXXXX" />
        </Section>
      </Form>
    </Sheet>
  );
}
