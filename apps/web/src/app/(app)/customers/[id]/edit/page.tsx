import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/ui';
import { apiGet } from '@/lib/api.server';
import { localName } from '@/lib/format';
import { requireCompanyUser } from '@/lib/guards';
import type { Customer } from '@/lib/types';
import { CustomerForm } from '../../customer-form';

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('customers'))('edit') };
}

export default async function EditCustomerPage({ params }: Props) {
  await requireCompanyUser('masterdata.manage');
  const id = encodeURIComponent((await params).id);
  const [customer, t, locale] = await Promise.all([apiGet<Customer>(`/customers/${id}`), getTranslations('customers'), getLocale()]);
  return (
    <>
      <PageHeader title={t('edit')} back={{ href: `/customers/${customer.id}`, label: localName(customer, locale) }} />
      <CustomerForm customer={customer} />
    </>
  );
}
