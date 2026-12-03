import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { apiGet } from '@/lib/api.server';
import { requireCompanyUser } from '@/lib/guards';
import { pickParams, toQuery, type SearchParams } from '@/lib/list';
import type { CustomerOption, Paged, ProjectRow } from '@/lib/types';
import { ProjectsView } from './projects-view';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('projects'))('title') };
}

export default async function ProjectsPage({ searchParams }: { searchParams: SearchParams }) {
  await requireCompanyUser('masterdata.manage');
  const params = pickParams(await searchParams, ['q', 'customerId', 'page'] as const);
  const [list, customers] = await Promise.all([apiGet<Paged<ProjectRow>>(`/projects${toQuery(params)}`), apiGet<CustomerOption[]>('/customers/options')]);
  return <ProjectsView list={list} customers={customers} params={params} />;
}
