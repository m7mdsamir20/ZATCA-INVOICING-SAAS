import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { SupportView } from '@/components/support';
import { apiGet } from '@/lib/api.server';
import { requirePlatformAdmin } from '@/lib/guards';
import { pickParams, toQuery, type SearchParams } from '@/lib/list';
import type { Paged, TicketRow } from '@/lib/types';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('support'))('deskTitle') };
}

/** The platform's support desk (docs/UI_PLAN.md, platform menu): every company's tickets. */
export default async function PlatformTicketsPage({ searchParams }: { searchParams: SearchParams }) {
  await requirePlatformAdmin();
  const params = pickParams(await searchParams, ['q', 'status', 'page'] as const);
  const list = await apiGet<Paged<TicketRow> & { open: number }>(`/platform/tickets${toQuery(params)}`);
  return <SupportView desk list={list} params={params} />;
}
