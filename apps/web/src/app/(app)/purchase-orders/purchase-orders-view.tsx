'use client';

import { Pencil, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { Form, SelectField, TextField } from '@/components/form';
import { FilterSelect, ListToolbar, Pager } from '@/components/list';
import { Modal } from '@/components/modal';
import { Button, EmptyState, PageHeader, Section, Sheet, Table, Td, Th } from '@/components/ui';
import { api } from '@/lib/api.client';
import { localName } from '@/lib/format';
import type { CustomerOption, Paged, ProjectOption, PurchaseOrderRow } from '@/lib/types';

type Editing = { mode: 'new' } | { mode: 'edit'; po: PurchaseOrderRow } | null;

/** Purchase orders (docs/UI_PLAN.md §3.7): one table, add and edit in a modal. */
export function PurchaseOrdersView({
  list,
  customers,
  projects,
  params,
}: {
  list: Paged<PurchaseOrderRow>;
  customers: CustomerOption[];
  projects: ProjectOption[];
  params: { q?: string | undefined; customerId?: string | undefined; projectId?: string | undefined };
}) {
  const t = useTranslations();
  const locale = useLocale();
  const [editing, setEditing] = useState<Editing>(null);
  const filtered = Boolean(params.q || params.customerId || params.projectId);
  // The project filter narrows to the chosen customer's projects.
  const projectChoices = projects.filter((p) => !params.customerId || p.customer.id === params.customerId);
  const projectLabel = (p: ProjectOption) => `${p.name} — ${localName(p.customer, locale)}`;
  const newButton = (
    <Button onClick={() => setEditing({ mode: 'new' })}>
      <Plus className="size-4" aria-hidden />
      {t('purchaseOrders.new')}
    </Button>
  );

  return (
    <>
      <PageHeader title={t('purchaseOrders.title')} actions={newButton} />
      <Sheet>
        <ListToolbar q={params.q} searchHint={t('purchaseOrders.searchHint')} active={filtered}>
          <FilterSelect name="customerId" label={t('purchaseOrders.customer')} value={params.customerId} resets={['projectId']} options={customers.map((c) => ({ value: c.id, label: localName(c, locale) }))} />
          <FilterSelect name="projectId" label={t('purchaseOrders.project')} value={params.projectId} options={projectChoices.map((p) => ({ value: p.id, label: p.name }))} />
        </ListToolbar>
        {list.total === 0 ? (
          filtered ? <EmptyState>{t('list.noResults')}</EmptyState> : <EmptyState action={newButton}>{t('purchaseOrders.empty')}</EmptyState>
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>{t('purchaseOrders.number')}</Th>
                  <Th>{t('purchaseOrders.project')}</Th>
                  <Th>{t('purchaseOrders.customer')}</Th>
                  <Th>
                    <span className="sr-only">{t('common.actions')}</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {list.items.map((po) => (
                  <tr key={po.id} className="hover:bg-paper/70">
                    <Td className="font-medium">
                      <span dir="auto">{po.number}</span>
                    </Td>
                    <Td>{po.project.name}</Td>
                    <Td>
                      <Link href={`/customers/${po.project.customer.id}`} className="hover:text-ledger hover:underline">
                        {localName(po.project.customer, locale)}
                      </Link>
                    </Td>
                    <Td className="text-end">
                      <Button variant="ghost" className="h-8 px-2" onClick={() => setEditing({ mode: 'edit', po })} aria-label={`${t('common.edit')}: ${po.number}`}>
                        <Pencil className="size-4" aria-hidden />
                        {t('common.edit')}
                      </Button>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <Pager page={list.page} pageSize={list.pageSize} total={list.total} params={params} />
          </>
        )}
      </Sheet>

      <Modal open={editing !== null} onOpenChangeAction={(open) => !open && setEditing(null)} title={editing?.mode === 'edit' ? t('purchaseOrders.edit') : t('purchaseOrders.new')}>
        {editing && (
          <PurchaseOrderForm
            po={editing.mode === 'edit' ? editing.po : undefined}
            projects={projects.map((p) => ({ value: p.id, label: projectLabel(p) }))}
            defaultProjectId={params.projectId}
            onSavedAction={() => setEditing(null)}
          />
        )}
      </Modal>
    </>
  );
}

function PurchaseOrderForm({
  po,
  projects,
  defaultProjectId,
  onSavedAction,
}: {
  po?: PurchaseOrderRow | undefined;
  projects: { value: string; label: string }[];
  defaultProjectId?: string | undefined;
  onSavedAction: () => void;
}) {
  const t = useTranslations();
  const router = useRouter();

  async function save(data: FormData) {
    const body = { number: String(data.get('number') ?? ''), projectId: String(data.get('projectId') ?? '') };
    if (po) await api('PUT', `/purchase-orders/${po.id}`, body);
    else await api('POST', '/purchase-orders', body);
    onSavedAction();
    router.refresh();
  }

  if (projects.length === 0) {
    return (
      <p className="px-5 py-6 text-sm text-muted">
        <Link href="/projects" className="text-ledger hover:underline">
          {t('purchaseOrders.noProjects')}
        </Link>
      </p>
    );
  }

  return (
    <Form action={save} submitLabel={po ? t('common.save') : t('purchaseOrders.create')}>
      <Section narrow>
        <TextField name="number" label={t('purchaseOrders.number')} required maxLength={60} dir="auto" defaultValue={po?.number ?? ''} autoFocus />
        <SelectField
          name="projectId"
          label={t('purchaseOrders.project')}
          required
          defaultValue={po?.project.id ?? defaultProjectId ?? ''}
          placeholder={t('purchaseOrders.chooseProject')}
          options={projects}
        />
      </Section>
    </Form>
  );
}
