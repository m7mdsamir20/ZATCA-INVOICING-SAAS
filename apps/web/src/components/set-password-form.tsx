'use client';

import { useTranslations } from 'next-intl';
import { useId } from 'react';
import { Form, PasswordField } from '@/components/form';
import { Section, Sheet } from '@/components/ui';
import { api } from '@/lib/api.client';

/**
 * Lets a manager set someone else's password (company manager → users, platform admin →
 * company managers). There is no email: the manager passes the new password on themselves.
 */
export function SetPasswordForm({ endpoint, title }: { endpoint: string; title?: string }) {
  const t = useTranslations('password');
  const formId = useId();

  async function save(data: FormData) {
    await api('PUT', endpoint, { password: String(data.get('password') ?? '') });
    // Don't leave the password sitting in the field after it was saved.
    (document.getElementById(formId) as HTMLFormElement | null)?.reset();
  }

  return (
    <Sheet>
      <Form id={formId} action={save} submitLabel={t('setSubmit')} success={t('setDone')}>
        <Section title={title ?? t('setTitle')} hint={t('setHint')}>
          <PasswordField name="password" label={t('label')} required minLength={10} />
        </Section>
      </Form>
    </Sheet>
  );
}
