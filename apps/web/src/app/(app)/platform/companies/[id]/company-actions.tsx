'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Form, SelectField, TextField } from '@/components/form';
import { ActionButton } from '@/components/action-button';
import { Section } from '@/components/ui';
import { api } from '@/lib/api.client';
import { isoDate } from '@/lib/format';
import type { TenantStatus } from '@/lib/types';

export function SubscriptionForm(props: {
  companyId: string;
  status: TenantStatus;
  subscriptionStart: string | null;
  subscriptionEnd: string | null;
}) {
  const t = useTranslations('companies');
  const router = useRouter();

  async function save(data: FormData) {
    await api('PATCH', `/platform/companies/${props.companyId}/subscription`, {
      status: String(data.get('status')),
      subscriptionStart: String(data.get('subscriptionStart') ?? ''),
      subscriptionEnd: String(data.get('subscriptionEnd') ?? ''),
    });
    router.refresh();
  }

  return (
    <Form action={save} submitLabel={t('saveSubscription')} success={useTranslations('common')('saved')}>
      <Section title={t('subscriptionSection')} hint={t('suspendHint')}>
        <SelectField
          name="status"
          label={t('status')}
          defaultValue={props.status}
          options={[
            { value: 'ACTIVE', label: t('statusActive') },
            { value: 'SUSPENDED', label: t('statusSuspended') },
          ]}
        />
        <div className="hidden sm:block" />
        <TextField name="subscriptionStart" label={t('subscriptionStart')} type="date" required defaultValue={isoDate(props.subscriptionStart)} />
        <TextField name="subscriptionEnd" label={t('subscriptionEnd')} type="date" required defaultValue={isoDate(props.subscriptionEnd)} />
      </Section>
    </Form>
  );
}

export function ResendInviteButton({ companyId, userId }: { companyId: string; userId: string }) {
  const t = useTranslations('companies');
  return (
    <ActionButton
      label={t('resendInvite')}
      done={t('inviteSent')}
      runAction={() => api('POST', `/platform/companies/${companyId}/managers/${userId}/resend-invite`)}
    />
  );
}
