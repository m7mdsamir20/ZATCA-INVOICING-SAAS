import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/ui';
import { apiGet } from '@/lib/api.server';
import { riyadhToday } from '@/lib/format';
import { requireCompanyUser } from '@/lib/guards';
import type { CustomerOption, DocumentDetail, IssuerOption } from '@/lib/types';
import { InvoiceForm } from '../../invoice-form';

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('invoices'))('edit') };
}

/** Only a draft ("under review") can be edited; anything else goes back to its page. */
export default async function EditInvoicePage({ params }: Props) {
  const me = await requireCompanyUser('documents.manage');
  const { id } = await params;
  const [doc, issuer, customers, t] = await Promise.all([
    apiGet<DocumentDetail>(`/documents/${encodeURIComponent(id)}`),
    apiGet<IssuerOption>('/documents/options/issuer'),
    apiGet<CustomerOption[]>('/documents/options/customers'),
    getTranslations(),
  ]);
  if (doc.kind !== 'INVOICE') redirect(`/notes/${doc.id}`);
  if (doc.status !== 'DRAFT') redirect(`/invoices/${doc.id}`);

  return (
    <>
      <PageHeader title={t('invoices.edit')} back={{ href: `/invoices/${doc.id}`, label: t('documents.draftNumber') }} />
      <InvoiceForm
        id={doc.id}
        initial={{
          profile: doc.profile,
          customerId: doc.customerId,
          projectId: doc.projectId,
          purchaseOrderId: doc.purchaseOrderId,
          supplyDate: doc.supplyDate,
          dueDate: doc.dueDate,
          paymentMethod: doc.paymentMethod,
          discount: doc.discount,
          lines: doc.lines.map((l) => ({ description: l.description, quantity: l.quantity, unitPrice: l.unitPrice })),
        }}
        issuer={issuer}
        customers={customers}
        canApprove={me.permissions.includes('documents.approve')}
        today={riyadhToday()}
      />
    </>
  );
}
