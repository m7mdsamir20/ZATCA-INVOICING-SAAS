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
import type { CustomerOption, Paged, ProjectRow } from '@/lib/types';

type Editing = { mode: 'new' } | { mode: 'edit'; project: ProjectRow } | null;

/** Projects (docs/UI_PLAN.md §3.6): one table, add and edit in a modal. */
export function ProjectsView({
  list,
  customers,
  params,
}: {
  list: Paged<ProjectRow>;
  customers: CustomerOption[];
  params: { q?: string | undefined; customerId?: string | undefined };
}) {
  const t = useTranslations();
  const locale = useLocale();
  const [editing, setEditing] = useState<Editing>(null);
  const filtered = Boolean(params.q || params.customerId);
  const customerOptions = customers.map((c) => ({ value: c.id, label: localName(c, locale) }));
  const newButton = (
    <Button onClick={() => setEditing({ mode: 'new' })}>
      <Plus className="size-4" aria-hidden />
      {t('projects.new')}
    </Button>
  );

  return (
    <>
      <PageHeader title={t('projects.title')} actions={newButton} />
      <Sheet>
        <ListToolbar q={params.q} searchHint={t('projects.searchHint')} active={filtered}>
          <FilterSelect name="customerId" label={t('projects.customer')} value={params.customerId} options={customerOptions} />
        </ListToolbar>
        {list.total === 0 ? (
          filtered ? <EmptyState>{t('list.noResults')}</EmptyState> : <EmptyState action={newButton}>{t('projects.empty')}</EmptyState>
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>{t('projects.name')}</Th>
                  <Th>{t('projects.customer')}</Th>
                  <Th num>{t('projects.purchaseOrders')}</Th>
                  <Th>
                    <span className="sr-only">{t('common.actions')}</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {list.items.map((p) => (
                  <tr key={p.id} className="hover:bg-paper/70">
                    <Td className="font-medium">{p.name}</Td>
                    <Td>
                      <Link href={`/customers/${p.customer.id}`} className="hover:text-ledger hover:underline">
                        {localName(p.customer, locale)}
                      </Link>
                    </Td>
                    <Td num>
                      <Link href={`/purchase-orders?projectId=${p.id}`} className="hover:text-ledger hover:underline">
                        {p._count.purchaseOrders}
                      </Link>
                    </Td>
                    <Td className="text-end">
                      <Button variant="ghost" className="h-8 px-2" onClick={() => setEditing({ mode: 'edit', project: p })} aria-label={`${t('common.edit')}: ${p.name}`}>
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

      <Modal open={editing !== null} onOpenChangeAction={(open) => !open && setEditing(null)} title={editing?.mode === 'edit' ? t('projects.edit') : t('projects.new')}>
        {editing && (
          <ProjectForm
            project={editing.mode === 'edit' ? editing.project : undefined}
            customers={customerOptions}
            defaultCustomerId={params.customerId}
            onSavedAction={() => setEditing(null)}
          />
        )}
      </Modal>
    </>
  );
}

function ProjectForm({
  project,
  customers,
  defaultCustomerId,
  onSavedAction,
}: {
  project?: ProjectRow | undefined;
  customers: { value: string; label: string }[];
  defaultCustomerId?: string | undefined;
  onSavedAction: () => void;
}) {
  const t = useTranslations();
  const router = useRouter();

  async function save(data: FormData) {
    const body = { name: String(data.get('name') ?? ''), customerId: String(data.get('customerId') ?? '') };
    if (project) await api('PUT', `/projects/${project.id}`, body);
    else await api('POST', '/projects', body);
    onSavedAction();
    router.refresh();
  }

  if (customers.length === 0) {
    return (
      <p className="px-5 py-6 text-sm text-muted">
        <Link href="/customers/new" className="text-ledger hover:underline">
          {t('projects.noCustomers')}
        </Link>
      </p>
    );
  }

  return (
    <Form action={save} submitLabel={project ? t('common.save') : t('projects.create')}>
      <Section narrow>
        <TextField name="name" label={t('projects.name')} required maxLength={200} defaultValue={project?.name ?? ''} autoFocus />
        <SelectField
          name="customerId"
          label={t('projects.customer')}
          required
          defaultValue={project?.customer.id ?? defaultCustomerId ?? ''}
          placeholder={t('projects.chooseCustomer')}
          options={customers}
        />
      </Section>
    </Form>
  );
}
