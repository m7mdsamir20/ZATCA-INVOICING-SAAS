'use client';

import { Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { ActionButton } from '@/components/action-button';
import { Form, TextField } from '@/components/form';
import { SidePanel } from '@/components/side-panel';
import { Button, Section, Sheet, Stamp, Table, Td, Th, type Tone } from '@/components/ui';
import { api } from '@/lib/api.client';
import { formatDate } from '@/lib/format';
import type { TaxRate, TaxRateState } from '@/lib/types';

const TONE: Record<TaxRateState, Tone> = { current: 'ok', scheduled: 'pending', past: 'draft' };

/** "15.00" → "15", "12.50" → "12.5" for display. */
const showRate = (rate: string) => String(Number(rate));

/** VAT rates by start date. Changing the rate means adding a new one; nothing is edited in place. */
export function TaxRates({ rates }: { rates: TaxRate[] }) {
  const t = useTranslations('taxRates');
  const locale = useLocale();
  const router = useRouter();
  const [adding, setAdding] = useState(false);

  return (
    <Sheet>
      <div className="flex items-center justify-between gap-3 border-b border-rule px-5 py-3">
        <div>
          <h2 className="text-base font-semibold">{t('title')}</h2>
          <p className="mt-0.5 max-w-[90ch] text-xs text-muted">{t('hint')}</p>
        </div>
        <Button onClick={() => setAdding(true)}>
          <Plus className="size-4" aria-hidden />
          {t('new')}
        </Button>
      </div>
      <Table>
        <thead>
          <tr>
            <Th>{t('ratePercent')}</Th>
            <Th>{t('effectiveFrom')}</Th>
            <Th>{t('state')}</Th>
            <Th />
          </tr>
        </thead>
        <tbody>
          {rates.map((rate) => (
            <tr key={rate.id} className="hover:bg-paper/70">
              <Td className="num font-medium">{showRate(rate.ratePercent)}%</Td>
              <Td>{formatDate(rate.effectiveFrom, locale)}</Td>
              <Td>
                <Stamp tone={TONE[rate.state]}>{t(rate.state)}</Stamp>
              </Td>
              <Td className="text-end">
                {rate.state === 'scheduled' && (
                  <ActionButton
                    variant="danger"
                    label={t('delete')}
                    done={t('deleted')}
                    confirm={t('deleteConfirm')}
                    runAction={async () => {
                      await api('DELETE', `/company/tax-rates/${rate.id}`);
                      router.refresh();
                    }}
                  />
                )}
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>

      <SidePanel open={adding} onOpenChangeAction={setAdding} title={t('new')} description={t('formHint')}>
        {adding && <TaxRateForm onSavedAction={() => setAdding(false)} />}
      </SidePanel>
    </Sheet>
  );
}

function TaxRateForm({ onSavedAction }: { onSavedAction: () => void }) {
  const t = useTranslations('taxRates');
  const router = useRouter();

  async function save(data: FormData) {
    await api('POST', '/company/tax-rates', {
      ratePercent: String(data.get('ratePercent') ?? ''),
      effectiveFrom: String(data.get('effectiveFrom') ?? ''),
    });
    onSavedAction();
    router.refresh();
  }

  return (
    <Form action={save} submitLabel={t('create')}>
      <Section narrow>
        <TextField name="ratePercent" label={t('ratePercent')} required inputMode="decimal" dir="ltr" placeholder="15" />
        <TextField name="effectiveFrom" label={t('effectiveFrom')} type="date" required />
      </Section>
    </Form>
  );
}
