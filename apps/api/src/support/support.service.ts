import { HttpStatus, Injectable } from '@nestjs/common';
import type { Prisma, TenantDb } from '@zatca/db';
import { SUPPORT_ATTACHMENT_MAX_BYTES, type Paged, type TicketListQuery, type TicketMessageInput, type TicketStatus } from '@zatca/shared';
import type { AuthContext, TenantAuth } from '../auth/auth.types.js';
import { AuditService } from '../common/audit.service.js';
import { DatabaseService } from '../common/database.service.js';
import { ApiError, badRequest, notFound } from '../common/errors.js';
import { paging } from '../masterdata/paging.js';

/** Where the caller looks from: one company, or the platform's support desk (every company). */
export type SupportScope = { tenantId: string } | { platform: true };

const LIST_SELECT = {
  id: true,
  tenantId: true,
  number: true,
  status: true,
  createdAt: true,
  lastMessageAt: true,
  messages: { take: 1, orderBy: { createdAt: 'asc' }, select: { body: true } },
  _count: { select: { messages: true } },
} satisfies Prisma.SupportTicketSelect;

type ListRow = Prisma.SupportTicketGetPayload<{ select: typeof LIST_SELECT }>;

const EXCERPT = 160;
/** Messages (with or without a file) one user may send per window: tickets are stored for good. */
export const SUPPORT_MESSAGES_PER_WINDOW = 20;
const WINDOW_MS = 10 * 60_000;

/**
 * Support tickets (APEX P52, docs/UI_PLAN.md §3.10). A company sees its own tickets through the
 * tenant-scoped client. The platform's support desk reads every company's tickets through the
 * platform client — tickets only, never invoices or anything else — and writes through the
 * ticket's own company scope.
 */
@Injectable()
export class SupportService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  private readonly hits = new Map<string, { count: number; resetAt: number }>();

  async list(scope: SupportScope, query: TicketListQuery) {
    const q = query.q;
    const number = q && /^#?\d{1,9}$/.test(q) ? Number(q.replace('#', '')) : undefined;
    const where: Prisma.SupportTicketWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(q
        ? {
            OR: [
              ...(number !== undefined ? [{ number }] : []),
              { messages: { some: { body: { contains: q } } } },
              ...('platform' in scope ? [{ tenant: { nameAr: { contains: q } } }, { tenant: { nameEn: { contains: q } } }] : []),
            ],
          }
        : {}),
    };
    const orderBy = [{ lastMessageAt: 'desc' as const }, { id: 'desc' as const }];
    const page = paging(query.page, query.pageSize);
    let rows: (ListRow & { company?: { id: string; nameAr: string; nameEn: string } })[];
    let total: number;
    let open: number;
    if ('platform' in scope) {
      const db = this.db.platform;
      [rows, total, open] = await Promise.all([
        db.supportTicket.findMany({ where, select: { ...LIST_SELECT, tenant: { select: { id: true, nameAr: true, nameEn: true } } }, orderBy, ...page }).then((r) => r.map(({ tenant, ...t }) => ({ ...t, company: tenant }))),
        db.supportTicket.count({ where }),
        db.supportTicket.count({ where: { status: 'OPEN' } }),
      ]);
    } else {
      const db = this.db.tenant(scope.tenantId);
      [rows, total, open] = await Promise.all([db.supportTicket.findMany({ where, select: LIST_SELECT, orderBy, ...page }), db.supportTicket.count({ where }), db.supportTicket.count({ where: { status: 'OPEN' } })]);
    }
    const items = rows.map(({ messages, _count, tenantId: _t, ...r }) => ({
      ...r,
      excerpt: excerpt(messages[0]?.body ?? ''),
      messages: _count.messages,
    }));
    const result: Paged<(typeof items)[number]> & { open: number } = { items, total, page: query.page, pageSize: query.pageSize, open };
    return result;
  }

  async get(scope: SupportScope, id: string) {
    const { db, ticket } = await this.find(scope, id);
    const messages = await db.supportMessage.findMany({
      where: { ticketId: ticket.id },
      select: { id: true, authorId: true, fromPlatform: true, body: true, attachmentName: true, attachmentType: true, createdAt: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const authorIds = [...new Set(messages.filter((m) => !m.fromPlatform && m.authorId).map((m) => m.authorId!))];
    const users = authorIds.length ? await db.user.findMany({ where: { id: { in: authorIds } }, select: { id: true, name: true } }) : [];
    const company = 'platform' in scope ? await this.db.platform.tenant.findUnique({ where: { id: ticket.tenantId }, select: { id: true, nameAr: true, nameEn: true } }) : null;
    return {
      id: ticket.id,
      number: ticket.number,
      status: ticket.status,
      createdAt: ticket.createdAt,
      lastMessageAt: ticket.lastMessageAt,
      ...(company ? { company } : {}),
      messages: messages.map(({ authorId, ...m }) => ({
        ...m,
        // The support team signs as a team; company users by name.
        author: m.fromPlatform ? null : (users.find((u) => u.id === authorId)?.name ?? null),
      })),
    };
  }

  async create(auth: TenantAuth, input: TicketMessageInput) {
    this.limit(auth.userId);
    const file = input.attachment ? decodeAttachment(input.attachment) : null;
    const db = this.db.tenant(auth.tenantId);
    const ticket = await db.$transaction(async (tx) => {
      const number = await nextTicketNumber(tx, auth.tenantId);
      const created = await tx.supportTicket.create({ data: { tenantId: auth.tenantId, number, createdById: auth.userId }, select: { id: true, number: true } });
      await tx.supportMessage.create({ data: { tenantId: auth.tenantId, ticketId: created.id, authorId: auth.userId, body: input.body, ...file } });
      return created;
    });
    await this.audit.log({ tenantId: auth.tenantId, actorId: auth.userId, action: 'support.ticket_created', entityType: 'SupportTicket', entityId: ticket.id, meta: { number: ticket.number }, ip: auth.ip });
    return ticket;
  }

  /** A reply reopens a closed ticket: the conversation goes on. */
  async reply(scope: SupportScope, auth: AuthContext, id: string, input: TicketMessageInput) {
    this.limit(auth.userId);
    const file = input.attachment ? decodeAttachment(input.attachment) : null;
    const { db, ticket } = await this.find(scope, id);
    const fromPlatform = 'platform' in scope;
    const now = new Date();
    await db.$transaction(async (tx) => {
      await tx.supportMessage.create({ data: { tenantId: ticket.tenantId, ticketId: ticket.id, authorId: auth.userId, fromPlatform, body: input.body, ...file, createdAt: now } });
      await tx.supportTicket.updateMany({ where: { id: ticket.id }, data: { lastMessageAt: now, status: 'OPEN' } });
    });
    await this.audit.log({ tenantId: ticket.tenantId, actorId: auth.userId, action: 'support.replied', entityType: 'SupportTicket', entityId: ticket.id, meta: { fromPlatform }, ip: auth.ip });
  }

  async setStatus(scope: SupportScope, auth: AuthContext, id: string, status: TicketStatus) {
    const { db, ticket } = await this.find(scope, id);
    if (ticket.status === status) return;
    await db.supportTicket.updateMany({ where: { id: ticket.id }, data: { status } });
    await this.audit.log({ tenantId: ticket.tenantId, actorId: auth.userId, action: status === 'CLOSED' ? 'support.closed' : 'support.reopened', entityType: 'SupportTicket', entityId: ticket.id, ip: auth.ip });
  }

  async attachment(scope: SupportScope, ticketId: string, messageId: string) {
    const { db, ticket } = await this.find(scope, ticketId);
    const message = await db.supportMessage.findFirst({ where: { id: messageId, ticketId: ticket.id }, select: { attachmentName: true, attachmentType: true, attachment: true } });
    if (!message?.attachment || !message.attachmentType) throw notFound();
    return { name: message.attachmentName ?? 'attachment', type: message.attachmentType, data: Buffer.from(message.attachment) };
  }

  /** In memory, like the print limiter: fine for one API instance (move to Redis when scaled out). */
  private limit(userId: string): void {
    const now = Date.now();
    const entry = this.hits.get(userId);
    if (!entry || entry.resetAt <= now) {
      this.hits.set(userId, { count: 1, resetAt: now + WINDOW_MS });
      if (this.hits.size > 10_000) for (const [k, e] of this.hits) if (e.resetAt <= now) this.hits.delete(k);
      return;
    }
    entry.count += 1;
    if (entry.count > SUPPORT_MESSAGES_PER_WINDOW) throw new ApiError(HttpStatus.TOO_MANY_REQUESTS, 'support.tooMany');
  }

  /** The ticket and the client scoped to its company; another company's ticket is "not found". */
  private async find(scope: SupportScope, id: string): Promise<{ db: TenantDb; ticket: { id: string; tenantId: string; number: number; status: string; createdAt: Date; lastMessageAt: Date } }> {
    const select = { id: true, tenantId: true, number: true, status: true, createdAt: true, lastMessageAt: true } as const;
    const ticket = 'platform' in scope ? await this.db.platform.supportTicket.findUnique({ where: { id }, select }) : await this.db.tenant(scope.tenantId).supportTicket.findFirst({ where: { id }, select });
    if (!ticket) throw notFound();
    return { db: this.db.tenant(ticket.tenantId), ticket };
  }
}

const excerpt = (body: string) => {
  const flat = body.replace(/\s+/g, ' ').trim();
  return flat.length > EXCERPT ? `${flat.slice(0, EXCERPT)}…` : flat;
};

async function nextTicketNumber(tx: Pick<TenantDb, 'numberSeries' | '$queryRaw'>, tenantId: string): Promise<number> {
  await tx.numberSeries.upsert({ where: { tenantId_kind: { tenantId, kind: 'TICKET' } }, create: { tenantId, kind: 'TICKET' }, update: {} });
  const [row] = await tx.$queryRaw<{ id: string; last: number }[]>`SELECT id, last FROM NumberSeries WHERE tenantId = ${tenantId} AND kind = 'TICKET' FOR UPDATE`;
  const next = Number(row!.last) + 1;
  await tx.numberSeries.updateMany({ where: { id: row!.id }, data: { last: next } });
  return next;
}

const TYPES: { type: 'image/png' | 'image/jpeg' | 'application/pdf'; ext: string; magic: (b: Buffer) => boolean }[] = [
  { type: 'image/png', ext: 'png', magic: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { type: 'image/jpeg', ext: 'jpg', magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { type: 'application/pdf', ext: 'pdf', magic: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-' },
];

/**
 * An attachment from its data: URL. The type comes from the file's own first bytes, never from the
 * label or the name: PNG, JPEG or PDF only (no SVG, no HTML, nothing that runs). The stored name is
 * only for display and the download's file name.
 */
export function decodeAttachment(input: { name: string; dataUrl: string }) {
  const match = /^data:[\w.+/-]*;base64,([A-Za-z0-9+/]+={0,2})$/.exec(input.dataUrl);
  if (!match) throw badRequest('validation', { attachment: 'attachment.type' });
  const bytes = Buffer.from(match[1]!, 'base64');
  if (bytes.length === 0) throw badRequest('validation', { attachment: 'attachment.type' });
  if (bytes.length > SUPPORT_ATTACHMENT_MAX_BYTES) throw badRequest('validation', { attachment: 'attachment.tooLarge' });
  const kind = TYPES.find((t) => t.magic(bytes));
  if (!kind) throw badRequest('validation', { attachment: 'attachment.type' });
  // Control characters and the characters file systems refuse become "_".
  const safe = [...input.name].map((c) => (c.charCodeAt(0) < 0x20 || c === '\u007f' || '\\/:*?"<>|'.includes(c) ? '_' : c)).join('');
  const base = safe
    .replace(/\.[^.]*$/, '')
    .trim()
    .slice(0, 100);
  return { attachmentName: `${base || 'attachment'}.${kind.ext}`, attachmentType: kind.type, attachment: new Uint8Array(bytes) };
}
