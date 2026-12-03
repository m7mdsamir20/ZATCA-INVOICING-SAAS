'use client';

import { CheckCheck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { ApproveDialog } from '@/components/approve-dialog';
import { emptyLine, LinesEditor, linesBody, toDraft, TotalsPanel, usePreview, type LineDraft } from '@/components/document-lines';
import { Form, SelectField, TextField } from '@/components/form';
import { Button, LinkButton, Section, Sheet } from '@/components/ui';
import { api, ApiRequestError } from '@/lib/api.client';
import { localName } from '@/lib/format';
import type { CustomerOption, DocumentProfile, IssuerOption, PaymentMethod, ProjectOption } from '@/lib/types';

const NONE = '__none';
const PAYMENT_METHODS: PaymentMethod[] = ['CASH', 'CREDIT', 'BANK_TRANSFER', 'CARD', 'OTHER'];
const UNIT_PROFILES: Record<string, DocumentProfile[]> = { '1100': ['STANDARD', 'SIMPLIFIED'], '1000': ['STANDARD'], '0100': ['SIMPLIFIED'] };

export interface InvoiceValues {
  profile: DocumentProfile;
  customerId: string | null;
  projectId: string | null;
  purchaseOrderId: string | null;
  supplyDate: string;
  dueDate: string;
  paymentMethod: PaymentMethod;
  discount: string;
  lines: { description: string; quantity: string; unitPrice: string }[];
}

/**
 * New invoice, edit of a draft, or a copy of another invoice (docs/UI_PLAN.md §3.2, APEX P43).
 * Totals come from the API as the user types; "save and approve" saves, then approves.
 */
export function InvoiceForm({
  id,
  initial,
  issuer,
  customers,
  canApprove,
  today,
}: {
  /** Set when editing a draft. */
  id?: string;
  initial?: InvoiceValues;
  /** Whether the company can issue yet (invoice code, ZATCA link) and which invoice types. */
  issuer: IssuerOption;
  customers: CustomerOption[];
  canApprove: boolean;
  today: string;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const allowedProfiles: readonly DocumentProfile[] = issuer.invoiceType ? (UNIT_PROFILES[issuer.invoiceType] ?? []) : ['STANDARD', 'SIMPLIFIED'];
  const [profile, setProfile] = useState<DocumentProfile>(initial?.profile ?? allowedProfiles[0] ?? 'STANDARD');
  const [customerId, setCustomerId] = useState(initial?.customerId ?? '');
  const [projectId, setProjectId] = useState(initial?.projectId ?? '');
  const [purchaseOrderId, setPurchaseOrderId] = useState(initial?.purchaseOrderId ?? '');
  const [supplyDate, setSupplyDate] = useState(initial?.supplyDate ?? today);
  const [dueDate, setDueDate] = useState(initial?.dueDate ?? today);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(initial?.paymentMethod ?? 'CASH');
  const [discount, setDiscount] = useState(initial?.discount && initial.discount !== '0' ? initial.discount : '');
  const [lines, setLines] = useState<LineDraft[]>(() => (initial?.lines.length ? initial.lines.map(toDraft) : [emptyLine()]));
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [orders, setOrders] = useState<{ id: string; number: string }[]>([]);
  const [confirming, setConfirming] = useState(false);
  const approveNext = useRef(false);

  const { totals, pending, error: previewError } = usePreview({ lines, discount, supplyDate });

  // Projects of the chosen customer, purchase orders of the chosen project.
  useEffect(() => {
    if (!customerId) return;
    let live = true;
    api<ProjectOption[]>('GET', `/documents/options/projects?customerId=${encodeURIComponent(customerId)}`).then((p) => live && setProjects(p), () => undefined);
    return () => {
      live = false;
    };
  }, [customerId]);
  useEffect(() => {
    if (!projectId) return;
    let live = true;
    api<{ id: string; number: string }[]>('GET', `/documents/options/purchase-orders?projectId=${encodeURIComponent(projectId)}`).then((o) => live && setOrders(o), () => undefined);
    return () => {
      live = false;
    };
  }, [projectId]);

  // Drafts can be saved before the company is ready; approval needs both.
  const notReady = !issuer.invoicePrefix ? t('documents.noInvoiceCode') : !issuer.linked ? t('documents.notLinked') : null;

  async function save() {
    const body = {
      profile,
      customerId: customerId || undefined,
      projectId: projectId || undefined,
      purchaseOrderId: purchaseOrderId || undefined,
      supplyDate,
      dueDate,
      paymentMethod,
      discount: discount.trim() || '0',
      lines: linesBody(lines),
    };
    const approve = approveNext.current;
    approveNext.current = false;
    let docId = id;
    if (docId) await api('PUT', `/invoices/${docId}`, body);
    else docId = (await api<{ id: string }>('POST', '/invoices', body)).id;

    if (approve) {
      try {
        await api('POST', `/documents/${docId}/approve`);
      } catch (err) {
        // Saved but not approved (e.g. not linked with ZATCA yet): the invoice page shows why.
        const key = err instanceof ApiRequestError ? err.body.error : 'internal';
        router.push(`/invoices/${docId}?approveError=${encodeURIComponent(key)}`);
        router.refresh();
        return;
      }
    }
    router.push(`/invoices/${docId}`);
    router.refresh();
  }

  const option = (v: string, label: string) => ({ value: v, label });

  return (
    <Sheet>
      <Form
        id="invoice-form"
        action={save}
        submitLabel={t('documents.save')}
        footer={
          <>
            {canApprove && (
              <Button variant="secondary" onClick={() => setConfirming(true)}>
                <CheckCheck className="size-4" aria-hidden />
                {t('documents.saveApprove')}
              </Button>
            )}
            <LinkButton variant="ghost" href={id ? `/invoices/${id}` : '/invoices'}>
              {t('documents.cancel')}
            </LinkButton>
          </>
        }
      >
        {notReady && (
          <p role="note" className="border-b border-rule bg-st-pending/10 px-5 py-3 text-sm text-ink">
            {notReady}
          </p>
        )}
        <Section title={t('documents.basics')}>
          <SelectField
            name="profile"
            label={t('documents.invoiceProfile')}
            value={profile}
            onValueChange={(v) => setProfile(v as DocumentProfile)}
            options={allowedProfiles.map((p) => option(p, t(`documents.profiles.${p}`)))}
            hint={t(`documents.profileHints.${profile}`)}
          />
          <SelectField
            name="customerId"
            label={t('documents.customer')}
            value={customerId || (profile === 'SIMPLIFIED' ? NONE : '')}
            placeholder={t('documents.customer')}
            onValueChange={(v) => {
              setCustomerId(v === NONE ? '' : v);
              setProjects([]);
              setProjectId('');
              setOrders([]);
              setPurchaseOrderId('');
            }}
            options={[
              ...(profile === 'SIMPLIFIED' ? [option(NONE, t('documents.noCustomer'))] : []),
              ...customers.map((c) => option(c.id, localName(c, locale))),
            ]}
          />
          <SelectField
            name="projectId"
            label={t('documents.project')}
            value={projectId || NONE}
            disabled={!customerId}
            onValueChange={(v) => {
              setProjectId(v === NONE ? '' : v);
              setOrders([]);
              setPurchaseOrderId('');
            }}
            options={[option(NONE, t('documents.none')), ...projects.map((p) => option(p.id, p.name))]}
          />
          <SelectField
            name="purchaseOrderId"
            label={t('documents.purchaseOrder')}
            value={purchaseOrderId || NONE}
            disabled={!projectId}
            onValueChange={(v) => setPurchaseOrderId(v === NONE ? '' : v)}
            options={[option(NONE, t('documents.none')), ...orders.map((o) => option(o.id, o.number))]}
          />
          <TextField name="issueDate" label={t('documents.issueDate')} disabled value="" placeholder="—" hint={t('documents.issueDateHint')} readOnly />
          <TextField name="supplyDate" label={t('documents.supplyDate')} type="date" required value={supplyDate} onChange={(e) => setSupplyDate(e.target.value)} />
          <TextField name="dueDate" label={t('documents.dueDate')} type="date" required value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          <SelectField
            name="paymentMethod"
            label={t('documents.paymentMethod')}
            value={paymentMethod}
            onValueChange={(v) => setPaymentMethod(v as PaymentMethod)}
            options={PAYMENT_METHODS.map((m) => option(m, t(`documents.paymentMethods.${m}`)))}
          />
          <TextField
            name="discount"
            label={t('documents.discount')}
            optional
            inputMode="decimal"
            dir="ltr"
            placeholder="0.00"
            value={discount}
            onChange={(e) => setDiscount(e.target.value)}
            hint={t('documents.discountHint')}
          />
        </Section>
        <Section title={t('documents.linesTitle')}>
          <div className="col-span-full">
            <LinesEditor lines={lines} onChangeAction={setLines} rows={totals?.rows} vatRate={totals?.doc.vatRate} />
          </div>
        </Section>
        <Section title={t('documents.totals.title')}>
          <div className="col-span-full">
            <TotalsPanel totals={totals?.doc} pending={pending} error={previewError} />
          </div>
        </Section>
      </Form>
      <ApproveDialog
        open={confirming}
        onOpenChangeAction={setConfirming}
        pending={false}
        onConfirmAction={() => {
          // The form's own submit runs the save (its button shows the progress), then approves.
          approveNext.current = true;
          setConfirming(false);
          (document.getElementById('invoice-form') as HTMLFormElement | null)?.requestSubmit();
        }}
      />
    </Sheet>
  );
}
