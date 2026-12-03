import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { SupportView } from '@/components/support';
import { apiGet } from '@/lib/api.server';
import { requireCompanyUser } from '@/lib/guards';
import { pickParams, toQuery, type SearchParams } from '@/lib/list';
import type { Paged, TicketRow } from '@/lib/types';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('support'))('title') };
}

/** The company's support tickets (docs/UI_PLAN.md §3.10): every company user. */
export default async function SupportPage({ searchParams }: { searchParams: SearchParams }) {
  await requireCompanyUser();
  const params = pickParams(await searchParams, ['q', 'status', 'page'] as const);
  const list = await apiGet<Paged<TicketRow> & { open: number }>(`/support/tickets${toQuery(params)}`);
  return <SupportView desk={false} list={list} params={params} />;
}
