import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/ui';
import { apiGet } from '@/lib/api.server';
import { requireCompanyUser } from '@/lib/guards';
import { pickParams, type SearchParams } from '@/lib/list';
import type { DocumentDetail } from '@/lib/types';
import { NoteForm } from '../note-form';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('notes'))('title') };
}

/** `?kind=CREDIT|DEBIT`, and `&originalId=` when started from the invoice's page. */
export default async function NewNotePage({ searchParams }: { searchParams: SearchParams }) {
  const me = await requireCompanyUser('documents.manage');
  const params = pickParams(await searchParams, ['kind', 'originalId'] as const);
  const kind = params.kind === 'DEBIT' ? 'DEBIT' : 'CREDIT';
  const [original, t] = await Promise.all([
    params.originalId ? apiGet<DocumentDetail>(`/documents/${encodeURIComponent(params.originalId)}`) : Promise.resolve(null),
    getTranslations(),
  ]);
  const usable = original && original.kind === 'INVOICE' && (original.status === 'CLEARED' || original.status === 'REPORTED') ? original : null;
  const back = usable ? { href: `/invoices/${usable.id}`, label: usable.number ?? t('invoices.title') } : { href: '/notes', label: t('notes.title') };

  return (
    <>
      <PageHeader title={kind === 'CREDIT' ? t('notes.newCredit') : t('notes.newDebit')} back={back} />
      <NoteForm kind={kind} original={usable} canApprove={me.permissions.includes('documents.approve')} />
    </>
  );
}
