'use client';

import { SUPPORT_ATTACHMENT_MAX_BYTES } from '@zatca/shared';
import { Paperclip, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useId, useState } from 'react';
import { ActionButton } from './action-button';
import { listHref, QuickTabs } from './documents';
import { Form, useFieldError, useErrorText } from './form';
import { ListToolbar, Pager } from './list';
import { Modal } from './modal';
import { Button, cx, EmptyState, PageHeader, Sheet, Stamp, Table, Td, Th } from './ui';
import { api, ApiRequestError } from '@/lib/api.client';
import { formatDateTime, localName } from '@/lib/format';
import type { Paged, TicketDetail, TicketRow, TicketStatus } from '@/lib/types';

const TYPES = ['image/png', 'image/jpeg', 'application/pdf'];
type Params = Record<'q' | 'status' | 'page', string | undefined>;

/**
 * Support tickets (docs/UI_PLAN.md §3.10, APEX P52). The company sees its own tickets and opens new
 * ones; the platform's support desk (`desk`) sees every company's and answers them. A ticket's
 * conversation opens in a modal.
 */
export function SupportView({ desk, list, params }: { desk: boolean; list: Paged<TicketRow> & { open: number }; params: Params }) {
  const t = useTranslations('support');
  const locale = useLocale();
  const router = useRouter();
  const page = desk ? '/platform/tickets' : '/support';
  const base = desk ? '/platform/tickets' : '/support/tickets';
  const [open, setOpen] = useState<{ mode: 'new' } | { mode: 'view'; id: string } | null>(null);
  const filters = { q: params.q, status: params.status };

  const newButton = desk ? null : (
    <Button onClick={() => setOpen({ mode: 'new' })}>
      <Plus className="size-4" aria-hidden />
      {t('new')}
    </Button>
  );

  return (
    <>
      <PageHeader title={desk ? t('deskTitle') : t('title')} actions={newButton} />
      <Sheet>
        <QuickTabs
          tabs={[
            { key: 'all', label: t('tabs.all'), href: listHref(page, params, { status: undefined }), active: !params.status },
            { key: 'OPEN', label: t('tabs.OPEN'), ...(list.open ? { count: list.open } : {}), href: listHref(page, params, { status: 'OPEN' }), active: params.status === 'OPEN' },
            { key: 'CLOSED', label: t('tabs.CLOSED'), href: listHref(page, params, { status: 'CLOSED' }), active: params.status === 'CLOSED' },
          ]}
        />
        <ListToolbar q={params.q} searchHint={desk ? t('deskSearchHint') : t('searchHint')} active={Boolean(params.q)} />
        {list.total === 0 ? (
          params.q || params.status ? <EmptyState>{t('noResults')}</EmptyState> : <EmptyState action={newButton}>{desk ? t('deskEmpty') : t('empty')}</EmptyState>
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th num>{t('number')}</Th>
                  {desk && <Th>{t('company')}</Th>}
                  <Th>{t('subject')}</Th>
                  <Th>{t('status')}</Th>
                  <Th num>{t('messages')}</Th>
                  <Th num>{t('lastActivity')}</Th>
                </tr>
              </thead>
              <tbody>
                {list.items.map((r) => (
                  <tr key={r.id} className="hover:bg-paper/70">
                    <Td num>
                      <button type="button" onClick={() => setOpen({ mode: 'view', id: r.id })} className="font-medium hover:text-ledger hover:underline" aria-label={t('viewTitle', { number: r.number })}>
                        #{r.number}
                      </button>
                    </Td>
                    {desk && <Td>{r.company ? localName(r.company, locale) : '—'}</Td>}
                    <Td className="max-w-[52ch]">
                      <button type="button" onClick={() => setOpen({ mode: 'view', id: r.id })} className="line-clamp-1 text-start hover:text-ledger">
                        {r.excerpt}
                      </button>
                    </Td>
                    <Td>
                      <TicketStamp status={r.status} />
                    </Td>
                    <Td num>{r.messages}</Td>
                    <Td num className="whitespace-nowrap">
                      {formatDateTime(r.lastMessageAt, locale)}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <Pager page={list.page} pageSize={list.pageSize} total={list.total} params={filters} />
          </>
        )}
      </Sheet>

      {!desk && (
        <Modal open={open?.mode === 'new'} onOpenChangeAction={(o) => !o && setOpen(null)} title={t('new')} description={t('newHint')}>
          {open?.mode === 'new' && (
            <MessageForm
              submitLabel={t('send')}
              bodyLabel={t('description')}
              sendAction={async (body) => {
                const created = await api<{ id: string }>('POST', base, body);
                setOpen({ mode: 'view', id: created.id });
                router.refresh();
              }}
            />
          )}
        </Modal>
      )}
      <TicketModal base={base} desk={desk} id={open?.mode === 'view' ? open.id : null} onCloseAction={() => setOpen(null)} onChangeAction={() => router.refresh()} />
    </>
  );
}

function TicketStamp({ status }: { status: TicketStatus }) {
  const t = useTranslations('support.statuses');
  return <Stamp tone={status === 'OPEN' ? 'pending' : 'draft'}>{t(status)}</Stamp>;
}

/** A ticket's conversation, the reply box, and closing or reopening it. */
function TicketModal({ base, desk, id, onCloseAction, onChangeAction }: { base: string; desk: boolean; id: string | null; onCloseAction: () => void; onChangeAction: () => void }) {
  const t = useTranslations('support');
  const tc = useTranslations('common');
  const locale = useLocale();
  const [ticket, setTicket] = useState<TicketDetail | null>(null);

  const load = useCallback(async (ticketId: string) => setTicket(await api<TicketDetail>('GET', `${base}/${ticketId}`)), [base]);

  useEffect(() => {
    if (!id) return;
    let live = true;
    void api<TicketDetail>('GET', `${base}/${id}`).then((r) => live && setTicket(r));
    return () => {
      live = false;
    };
  }, [base, id]);

  const shown = ticket && ticket.id === id ? ticket : null;
  async function changed() {
    if (!shown) return;
    await load(shown.id);
    onChangeAction();
  }

  return (
    <Modal open={id !== null} onOpenChangeAction={(o) => !o && onCloseAction()} title={shown ? t('viewTitle', { number: shown.number }) : t('title')}>
      {!shown ? (
        <p className="px-5 py-6 text-sm text-muted">{tc('loading')}</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3 border-b border-rule px-5 py-3 text-sm">
            <TicketStamp status={shown.status} />
            {shown.company && <span className="font-medium">{localName(shown.company, locale)}</span>}
            <span className="ms-auto">
              <ActionButton
                // A fresh button once the status flips: the new stamp is the feedback.
                key={shown.status}
                variant="secondary"
                label={shown.status === 'OPEN' ? t('close') : t('reopen')}
                done={shown.status === 'OPEN' ? t('closed') : t('reopened')}
                runAction={async () => {
                  await api('POST', `${base}/${shown.id}/status`, { status: shown.status === 'OPEN' ? 'CLOSED' : 'OPEN' });
                  await changed();
                }}
              />
            </span>
          </div>
          <ol className="space-y-3 px-5 py-4" aria-label={t('conversation')}>
            {shown.messages.map((m) => {
              // The other side's messages sit on a tint, so a long thread reads as a conversation.
              const theirs = desk ? !m.fromPlatform : m.fromPlatform;
              return (
                <li key={m.id} className={cx('rounded-md border px-4 py-3 text-sm', theirs ? 'border-ledger/25 bg-ledger-tint/50' : 'border-rule bg-sheet')}>
                  <p className="mb-1.5 flex flex-wrap items-baseline gap-x-2 text-xs text-muted">
                    <span className="font-semibold text-ink">{m.fromPlatform ? t('team') : (m.author ?? t('formerUser'))}</span>
                    <span className="num">{formatDateTime(m.createdAt, locale)}</span>
                  </p>
                  <p className="whitespace-pre-wrap break-words leading-relaxed">{m.body}</p>
                  {m.attachmentName && (
                    <a href={`/api${base}/${shown.id}/messages/${m.id}/attachment`} download className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-ledger hover:underline">
                      <Paperclip className="size-3.5" aria-hidden />
                      <bdi>{m.attachmentName}</bdi>
                    </a>
                  )}
                </li>
              );
            })}
          </ol>
          <div className="border-t border-rule">
            <MessageForm
              // A new form after each reply: the box empties.
              key={shown.messages.length}
              submitLabel={t('reply')}
              bodyLabel={shown.status === 'CLOSED' ? t('replyReopens') : t('replyLabel')}
              sendAction={async (body) => {
                await api('POST', `${base}/${shown.id}/messages`, body);
                await changed();
              }}
            />
          </div>
        </>
      )}
    </Modal>
  );
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.readAsDataURL(file);
  });
}

/** The text and the optional attachment of a new ticket or a reply. */
function MessageForm({ submitLabel, bodyLabel, sendAction }: { submitLabel: string; bodyLabel: string; sendAction: (body: { body: string; attachment?: { name: string; dataUrl: string } }) => Promise<void> }) {
  async function submit(data: FormData) {
    const file = data.get('file');
    let attachment: { name: string; dataUrl: string } | undefined;
    if (file instanceof File && file.size > 0) {
      // Checked again on the server from the file's own bytes; this just answers sooner.
      if (!TYPES.includes(file.type)) throw new ApiRequestError(400, { error: 'validation', fields: { attachment: 'attachment.type' } });
      if (file.size > SUPPORT_ATTACHMENT_MAX_BYTES) throw new ApiRequestError(400, { error: 'validation', fields: { attachment: 'attachment.tooLarge' } });
      attachment = { name: file.name, dataUrl: await readAsDataUrl(file) };
    }
    await sendAction({ body: String(data.get('body') ?? ''), ...(attachment ? { attachment } : {}) });
  }

  return (
    <Form action={submit} submitLabel={submitLabel}>
      <div className="space-y-4 px-5 py-4">
        <BodyField label={bodyLabel} />
        <AttachmentField />
      </div>
    </Form>
  );
}

function BodyField({ label }: { label: string }) {
  const id = useId();
  const error = useFieldError('body');
  const errorText = useErrorText();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-ink">
        {label}
      </label>
      <textarea
        id={id}
        name="body"
        required
        rows={4}
        maxLength={5000}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className="block w-full rounded-md border border-rule-strong bg-sheet px-3 py-2 text-sm leading-relaxed text-ink aria-[invalid=true]:border-st-bad"
      />
      {error && (
        <p id={`${id}-error`} className="mt-1 text-xs text-st-bad">
          {errorText(error)}
        </p>
      )}
    </div>
  );
}

/** The browser's own file button speaks the browser's language: ours speaks the app's. */
function AttachmentField() {
  const t = useTranslations('support');
  const id = useId();
  const error = useFieldError('attachment');
  const errorText = useErrorText();
  const [name, setName] = useState<string | null>(null);
  return (
    <div>
      <p className="mb-1 text-xs font-medium text-ink">
        {t('attachment')} <span className="font-normal text-muted">({t('attachmentHint')})</span>
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <label
          htmlFor={id}
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-rule-strong bg-sheet px-3 text-sm font-medium hover:bg-ledger-tint focus-within:outline-2 focus-within:outline-ledger"
        >
          <Paperclip className="size-4" aria-hidden />
          {name ? t('attachmentChange') : t('attachmentChoose')}
          <input
            id={id}
            name="file"
            type="file"
            accept={TYPES.join(',')}
            className="sr-only"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : undefined}
            onChange={(e) => setName(e.target.files?.[0]?.name ?? null)}
          />
        </label>
        <bdi className="min-w-0 truncate text-sm text-muted">{name ?? t('attachmentNone')}</bdi>
      </div>
      {error && (
        <p id={`${id}-error`} className="mt-1 text-xs text-st-bad">
          {errorText(error)}
        </p>
      )}
    </div>
  );
}
