import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { DocumentView } from '@/components/document-view';
import { apiGet } from '@/lib/api.server';
import { requireCompanyUser } from '@/lib/guards';
import { pickParams, type SearchParams } from '@/lib/list';
import type { DocumentDetail } from '@/lib/types';

type Props = { params: Promise<{ id: string }>; searchParams: SearchParams };

const load = async (params: Props['params']) => apiGet<DocumentDetail>(`/documents/${encodeURIComponent((await params).id)}`);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await requireCompanyUser('documents.view');
  const doc = await load(params);
  return { title: doc.number ?? (await getTranslations('notes'))('title') };
}

export default async function NotePage({ params, searchParams }: Props) {
  const me = await requireCompanyUser('documents.view');
  const doc = await load(params);
  if (doc.kind === 'INVOICE') redirect(`/invoices/${doc.id}`);
  const { approveError } = pickParams(await searchParams, ['approveError'] as const);
  return <DocumentView doc={doc} me={me} approveError={approveError} />;
}
