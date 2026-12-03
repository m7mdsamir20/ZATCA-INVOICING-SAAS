import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { apiGet } from '@/lib/api.server';
import { requireCompanyUser } from '@/lib/guards';
import { pickParams, toQuery, type SearchParams } from '@/lib/list';
import type { CustomerOption, Paged, ProjectOption, PurchaseOrderRow } from '@/lib/types';
import { PurchaseOrdersView } from './purchase-orders-view';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('purchaseOrders'))('title') };
}

export default async function PurchaseOrdersPage({ searchParams }: { searchParams: SearchParams }) {
  await requireCompanyUser('masterdata.manage');
  const params = pickParams(await searchParams, ['q', 'customerId', 'projectId', 'page'] as const);
  const [list, customers, projects] = await Promise.all([
    apiGet<Paged<PurchaseOrderRow>>(`/purchase-orders${toQuery(params)}`),
    apiGet<CustomerOption[]>('/customers/options'),
    apiGet<ProjectOption[]>('/projects/options'),
  ]);
  return <PurchaseOrdersView list={list} customers={customers} projects={projects} params={params} />;
}
