import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { apiGet } from '@/lib/api.server';
import { requireCompanyUser } from '@/lib/guards';
import { pickParams, toQuery, type SearchParams } from '@/lib/list';
import type { CustomerOption, Paged, ReceiptRow } from '@/lib/types';
import { ReceiptsView } from './receipts-view';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('receipts'))('title') };
}

/**
 * Receipt vouchers (docs/UI_PLAN.md §3.4): the table is the page; a new receipt and a receipt's
 * details open in a modal. `?pay=<invoiceId>&for=<customerId>` opens the form for that invoice
 * (the "record a receipt" button of an invoice).
 */
export default async function ReceiptsPage({ searchParams }: { searchParams: SearchParams }) {
  await requireCompanyUser('receipts.manage');
  const all = await searchParams;
  const params = pickParams(all, ['q', 'customerId', 'paymentMethod', 'from', 'to', 'page'] as const);
  const pay = pickParams(all, ['pay', 'for'] as const);
  const [list, customers, bank] = await Promise.all([
    apiGet<Paged<ReceiptRow>>(`/receipts${toQuery(params)}`),
    apiGet<CustomerOption[]>('/receipts/options/customers'),
    apiGet<{ bank: { bankName: string; iban: string } | null }>('/receipts/options/bank'),
  ]);
  return <ReceiptsView list={list} customers={customers} bank={bank.bank} params={params} pay={pay.pay && pay.for ? { invoiceId: pay.pay, customerId: pay.for } : null} />;
}
