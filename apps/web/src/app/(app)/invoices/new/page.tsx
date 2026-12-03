import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/ui';
import { apiGet } from '@/lib/api.server';
import { riyadhToday } from '@/lib/format';
import { requireCompanyUser } from '@/lib/guards';
import { pickParams, type SearchParams } from '@/lib/list';
import type { CustomerOption, DocumentDetail, IssuerOption } from '@/lib/types';
import { InvoiceForm, type InvoiceValues } from '../invoice-form';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('invoices'))('new') };
}

/** New invoice; `?copy=<id>` starts from another invoice (e.g. to correct a rejected one). */
export default async function NewInvoicePage({ searchParams }: { searchParams: SearchParams }) {
  const me = await requireCompanyUser('documents.manage');
  const { copy } = pickParams(await searchParams, ['copy'] as const);
  const [issuer, customers, source, t] = await Promise.all([
    apiGet<IssuerOption>('/documents/options/issuer'),
    apiGet<CustomerOption[]>('/documents/options/customers'),
    copy ? apiGet<DocumentDetail>(`/documents/${encodeURIComponent(copy)}`) : Promise.resolve(null),
    getTranslations(),
  ]);
  const today = riyadhToday();
  const initial: InvoiceValues | undefined =
    source && source.kind === 'INVOICE'
      ? {
          profile: source.profile,
          customerId: source.customerId,
          projectId: source.projectId,
          purchaseOrderId: source.purchaseOrderId,
          supplyDate: source.supplyDate,
          dueDate: source.dueDate < today ? today : source.dueDate,
          paymentMethod: source.paymentMethod,
          discount: source.discount,
          lines: source.lines.map((l) => ({ description: l.description, quantity: l.quantity, unitPrice: l.unitPrice })),
        }
      : undefined;

  return (
    <>
      <PageHeader title={t('invoices.new')} back={{ href: '/invoices', label: t('invoices.title') }} />
      <InvoiceForm
        {...(initial ? { initial } : {})}
        issuer={issuer}
        customers={customers}
        canApprove={me.permissions.includes('documents.approve')}
        today={today}
      />
    </>
  );
}
