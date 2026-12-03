'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Form, TextField } from '@/components/form';
import { Section, Sheet } from '@/components/ui';
import { api } from '@/lib/api.client';
import type { CompanyProfile } from '@/lib/types';

/** The visible number of an invoice: code + six-digit sequence (docs/UI_PLAN.md §5). */
const invoiceNumber = (prefix: string, n: number) => `${prefix}-${String(n).padStart(6, '0')}`;

/**
 * The invoice code and first number, set by the company manager. Saved on its own; fixed once the
 * company has issued a document (the API refuses a change then).
 */
export function NumberingForm({ profile }: { profile: CompanyProfile }) {
  const t = useTranslations('numbering');
  const tc = useTranslations('common');
  const router = useRouter();
  const [prefix, setPrefix] = useState(profile.invoicePrefix ?? '');
  const [start, setStart] = useState(String(profile.invoiceNumberStart));
  const locked = profile.numberingLocked;
  const cleanPrefix = prefix.trim().toUpperCase();
  const startNumber = Number(start);
  const preview = /^[A-Z0-9]{2,6}$/.test(cleanPrefix) && Number.isInteger(startNumber) && startNumber >= 1 ? invoiceNumber(cleanPrefix, startNumber) : null;

  async function save() {
    await api('PUT', '/company/profile/numbering', { invoicePrefix: cleanPrefix, invoiceNumberStart: startNumber });
    router.refresh();
  }

  const hint = locked
    ? t('locked')
    : preview
      ? t.rich('firstNumber', {
          number: preview,
          // Keep "INV-000001" in reading order inside Arabic text.
          n: (chunks) => (
            <bdi dir="ltr" className="num font-medium text-ink">
              {chunks}
            </bdi>
          ),
        })
      : t('intro');

  const fields = (
    <Section title={t('title')} hint={hint}>
      <TextField
        name="invoicePrefix"
        label={t('invoicePrefix')}
        hint={t('invoicePrefixHint')}
        required
        dir="ltr"
        maxLength={6}
        autoComplete="off"
        spellCheck={false}
        disabled={locked}
        value={prefix}
        onChange={(e) => setPrefix(e.target.value.toUpperCase())}
      />
      <TextField
        name="invoiceNumberStart"
        label={t('invoiceNumberStart')}
        hint={t('invoiceNumberHint')}
        type="number"
        min={1}
        required
        dir="ltr"
        disabled={locked}
        value={start}
        onChange={(e) => setStart(e.target.value)}
      />
    </Section>
  );

  return <Sheet className="mt-5">{locked ? fields : <Form action={save} success={tc('saved')}>{fields}</Form>}</Sheet>;
}
