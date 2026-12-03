import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/ui';
import { apiGet } from '@/lib/api.server';
import { requireCompanyUser } from '@/lib/guards';
import type { DocumentDetail } from '@/lib/types';
import { NoteForm } from '../../note-form';

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('notes'))('title') };
}

export default async function EditNotePage({ params }: Props) {
  const me = await requireCompanyUser('documents.manage');
  const doc = await apiGet<DocumentDetail>(`/documents/${encodeURIComponent((await params).id)}`);
  if (doc.kind === 'INVOICE') redirect(`/invoices/${doc.id}`);
  if (doc.status !== 'DRAFT' || !doc.originalId) redirect(`/notes/${doc.id}`);
  const [original, t] = await Promise.all([apiGet<DocumentDetail>(`/documents/${encodeURIComponent(doc.originalId)}`), getTranslations()]);
  const kind = doc.kind;

  return (
    <>
      <PageHeader title={kind === 'CREDIT' ? t('notes.editCredit') : t('notes.editDebit')} back={{ href: `/notes/${doc.id}`, label: t('documents.draftNumber') }} />
      <NoteForm
        kind={kind}
        id={doc.id}
        original={original}
        initial={{
          originalId: doc.originalId,
          noteType: doc.noteType,
          reason: doc.reason ?? '',
          lines: doc.lines.map((l) => ({ description: l.description, quantity: l.quantity, unitPrice: l.unitPrice })),
        }}
        canApprove={me.permissions.includes('documents.approve')}
      />
    </>
  );
}
