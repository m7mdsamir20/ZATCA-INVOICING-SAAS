'use client';

import { useTranslations } from 'next-intl';
import { Form, PasswordField } from '@/components/form';
import { Section, Sheet } from '@/components/ui';
import { api, ApiRequestError } from '@/lib/api.client';

export function ChangePasswordForm() {
  const t = useTranslations('account');

  async function save(data: FormData) {
    const value = (name: string) => String(data.get(name) ?? '');
    if (value('newPassword') !== value('confirmPassword')) {
      throw new ApiRequestError(400, { error: 'validation', fields: { confirmPassword: 'password.mismatch' } });
    }
    await api('POST', '/auth/change-password', {
      currentPassword: value('currentPassword'),
      newPassword: value('newPassword'),
    });
    (document.getElementById('change-password') as HTMLFormElement | null)?.reset();
  }

  return (
    <Sheet>
      <Form id="change-password" action={save} submitLabel={t('submit')} success={t('done')}>
        <Section title={t('changePassword')} hint={t('changeHint')}>
          <PasswordField name="currentPassword" label={t('currentPassword')} autoComplete="current-password" required />
          <PasswordField name="newPassword" label={t('newPassword')} required minLength={10} />
          <PasswordField name="confirmPassword" label={t('confirmPassword')} required minLength={10} />
        </Section>
      </Form>
    </Sheet>
  );
}
