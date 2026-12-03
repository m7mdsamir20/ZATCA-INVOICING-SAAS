import { SUPPORT_ATTACHMENT_MAX_BYTES } from '@zatca/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SUPPORT_MESSAGES_PER_WINDOW } from '../support/support.service.js';
import { call, createCompany, createPlatformAdmin, createTestContext, login, testPassword, unique, ORIGIN, type TestCompany, type TestContext } from './helpers.js';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);
const PDF = Buffer.from('%PDF-1.4\n%fake\n');
const dataUrl = (bytes: Buffer, label = 'application/octet-stream') => `data:${label};base64,${bytes.toString('base64')}`;

describe('support tickets', () => {
  let ctx: TestContext;
  let admin: { cookie: string };
  let a: TestCompany;
  let b: TestCompany;

  const download = (url: string, cookie: string) => ctx.app.inject({ method: 'GET', url, headers: { cookie, origin: ORIGIN } });

  async function open(company: TestCompany, body: string, attachment?: { name: string; dataUrl: string }) {
    const res = await call(ctx, 'POST', '/api/support/tickets', { cookie: company.managerCookie, body: { body, ...(attachment ? { attachment } : {}) } });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body as { id: string; number: number };
  }

  beforeAll(async () => {
    ctx = await createTestContext();
    admin = await createPlatformAdmin(ctx);
    a = await createCompany(ctx, admin.cookie);
    b = await createCompany(ctx, admin.cookie);
  }, 60_000);
  afterAll(async () => {
    await ctx.close();
  });

  it('numbers tickets per company and lists them with an excerpt', async () => {
    const first = await open(a, 'الطباعة مش شغالة عندي من الصبح');
    const second = await open(a, 'سؤال عن  الإشعار\nالدائن');
    expect(second.number).toBe(first.number + 1);
    expect((await open(b, 'تذكرة شركة تانية')).number).toBe(1);

    const list = await call(ctx, 'GET', '/api/support/tickets', { cookie: a.managerCookie });
    expect(list.status).toBe(200);
    expect(list.body).toMatchObject({ total: 2, open: 2 });
    expect(list.body.items[0]).toMatchObject({ id: second.id, status: 'OPEN', excerpt: 'سؤال عن الإشعار الدائن', messages: 1 });
    expect(list.body.items[0].tenantId).toBeUndefined();
    expect((await call(ctx, 'GET', '/api/support/tickets?q=الطباعة', { cookie: a.managerCookie })).body.total).toBe(1);
    expect((await call(ctx, 'GET', `/api/support/tickets?q=${first.number}`, { cookie: a.managerCookie })).body.items[0].id).toBe(first.id);
    expect((await call(ctx, 'POST', '/api/support/tickets', { cookie: a.managerCookie, body: { body: 'اه' } })).status).toBe(400);
  });

  it('keeps a conversation between the company and the support team', async () => {
    const ticket = await open(a, 'محتاج مساعدة في الربط مع الهيئة');
    // The platform desk sees it, with the company's name, and answers as the team.
    const desk = await call(ctx, 'GET', '/api/platform/tickets?status=OPEN', { cookie: admin.cookie });
    expect(desk.status).toBe(200);
    expect(desk.body.items.find((t: { id: string }) => t.id === ticket.id)).toMatchObject({ company: { id: a.id } });
    expect((await call(ctx, 'POST', `/api/platform/tickets/${ticket.id}/messages`, { cookie: admin.cookie, body: { body: 'جرّب تدخل الـ OTP تاني' } })).status).toBe(204);
    expect((await call(ctx, 'POST', `/api/support/tickets/${ticket.id}/messages`, { cookie: a.managerCookie, body: { body: 'تمام اشتغلت، شكراً' } })).status).toBe(204);

    const view = await call(ctx, 'GET', `/api/support/tickets/${ticket.id}`, { cookie: a.managerCookie });
    expect(view.status).toBe(200);
    expect(view.body.company).toBeUndefined();
    expect(view.body.messages.map((m: { fromPlatform: boolean; author: string | null }) => [m.fromPlatform, m.author])).toEqual([
      [false, 'مدير اختبار'],
      [true, null],
      [false, 'مدير اختبار'],
    ]);

    // Closing, and a reply reopening it.
    expect((await call(ctx, 'POST', `/api/support/tickets/${ticket.id}/status`, { cookie: a.managerCookie, body: { status: 'CLOSED' } })).status).toBe(204);
    expect((await call(ctx, 'GET', '/api/support/tickets?status=CLOSED', { cookie: a.managerCookie })).body.items.map((t: { id: string }) => t.id)).toEqual([ticket.id]);
    expect((await call(ctx, 'POST', `/api/platform/tickets/${ticket.id}/messages`, { cookie: admin.cookie, body: { body: 'لو احتجت حاجة تانية قولنا' } })).status).toBe(204);
    expect((await call(ctx, 'GET', `/api/support/tickets/${ticket.id}`, { cookie: a.managerCookie })).body.status).toBe('OPEN');
    expect((await call(ctx, 'POST', `/api/platform/tickets/${ticket.id}/status`, { cookie: admin.cookie, body: { status: 'CLOSED' } })).status).toBe(204);
    expect((await call(ctx, 'GET', `/api/platform/tickets/${ticket.id}`, { cookie: admin.cookie })).body).toMatchObject({ status: 'CLOSED', company: { id: a.id } });

    const audit = await ctx.db.auditLog.findMany({ where: { tenantId: a.id, entityId: ticket.id }, select: { action: true } });
    expect(audit.map((r) => r.action).sort()).toEqual(['support.closed', 'support.closed', 'support.replied', 'support.replied', 'support.replied', 'support.ticket_created']);
  });

  it('accepts PNG, JPEG and PDF by their bytes, and serves them only as downloads', async () => {
    // The label says PNG but the bytes are PDF: the bytes win, and the name follows the type.
    const ticket = await open(a, 'مرفق صورة الخطأ', { name: 'شاشة الخطأ.png', dataUrl: dataUrl(PDF, 'image/png') });
    const view = await call(ctx, 'GET', `/api/support/tickets/${ticket.id}`, { cookie: a.managerCookie });
    const message = view.body.messages[0];
    expect(message).toMatchObject({ attachmentName: 'شاشة الخطأ.pdf', attachmentType: 'application/pdf' });
    expect(message.attachment).toBeUndefined();

    const url = `/api/support/tickets/${ticket.id}/messages/${message.id}/attachment`;
    const res = await download(url, a.managerCookie);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="_+\.pdf"; filename\*=UTF-8''/);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect(res.rawPayload.equals(PDF)).toBe(true);
    // The support desk downloads it too; another company does not.
    expect((await download(`/api/platform/tickets/${ticket.id}/messages/${message.id}/attachment`, admin.cookie)).statusCode).toBe(200);
    expect((await download(url, b.managerCookie)).statusCode).toBe(404);

    // A reply with a PNG.
    expect((await call(ctx, 'POST', `/api/platform/tickets/${ticket.id}/messages`, { cookie: admin.cookie, body: { body: 'دي الخطوات', attachment: { name: 'steps', dataUrl: dataUrl(PNG) } } })).status).toBe(204);
    const reply = (await call(ctx, 'GET', `/api/support/tickets/${ticket.id}`, { cookie: a.managerCookie })).body.messages[1];
    expect(reply).toMatchObject({ attachmentName: 'steps.png', attachmentType: 'image/png' });
    // A message without one, and a message of another ticket.
    const plain = await open(a, 'من غير مرفق');
    const plainMessage = (await call(ctx, 'GET', `/api/support/tickets/${plain.id}`, { cookie: a.managerCookie })).body.messages[0].id;
    expect((await download(`/api/support/tickets/${plain.id}/messages/${plainMessage}/attachment`, a.managerCookie)).statusCode).toBe(404);
    expect((await download(`/api/support/tickets/${plain.id}/messages/${message.id}/attachment`, a.managerCookie)).statusCode).toBe(404);

    // Refused: an SVG/HTML file, something that is not base64, and a file over the limit.
    const refused = async (attachment: { name: string; dataUrl: string }) => {
      const r = await call(ctx, 'POST', '/api/support/tickets', { cookie: a.managerCookie, body: { body: 'مرفق مرفوض', attachment } });
      expect(r.status).toBe(400);
      return r.body;
    };
    expect(await refused({ name: 'x.svg', dataUrl: dataUrl(Buffer.from('<svg onload="alert(1)"/>'), 'image/svg+xml') })).toMatchObject({ fields: { attachment: 'attachment.type' } });
    expect(await refused({ name: 'x.png', dataUrl: 'data:image/png;base64,***' })).toMatchObject({ fields: { attachment: 'attachment.type' } });
    const big = Buffer.concat([PNG, Buffer.alloc(SUPPORT_ATTACHMENT_MAX_BYTES)]);
    expect(await refused({ name: 'big.png', dataUrl: dataUrl(big) })).toMatchObject({ fields: { attachment: 'attachment.tooLarge' } });
  });

  it('isolates companies and keeps the desk to platform admins', async () => {
    const ticket = await open(b, 'تذكرة سرية لشركة ب');
    for (const [method, path, body] of [
      ['GET', `/api/support/tickets/${ticket.id}`, undefined],
      ['POST', `/api/support/tickets/${ticket.id}/messages`, { body: 'محاولة رد' }],
      ['POST', `/api/support/tickets/${ticket.id}/status`, { status: 'CLOSED' }],
    ] as const) {
      expect((await call(ctx, method, path, { cookie: a.managerCookie, ...(body ? { body } : {}) })).status).toBe(404);
    }
    expect((await call(ctx, 'GET', '/api/support/tickets', { cookie: a.managerCookie })).body.items.some((t: { id: string }) => t.id === ticket.id)).toBe(false);
    expect((await call(ctx, 'GET', `/api/support/tickets/${ticket.id}`, { cookie: b.managerCookie })).body.status).toBe('OPEN');

    // A company user is never the support desk, and the platform admin has no company tickets.
    expect((await call(ctx, 'GET', '/api/platform/tickets', { cookie: a.managerCookie })).status).toBe(404);
    expect((await call(ctx, 'POST', `/api/platform/tickets/${ticket.id}/messages`, { cookie: a.managerCookie, body: { body: 'انتحال' } })).status).toBe(404);
    expect([401, 403]).toContain((await call(ctx, 'GET', '/api/support/tickets', { cookie: admin.cookie })).status);
    expect((await call(ctx, 'GET', '/api/platform/tickets/not-an-id!', { cookie: admin.cookie })).status).toBe(404);

    // Every company user may open a ticket, whatever their role.
    const roles = (await call(ctx, 'GET', '/api/company/roles', { cookie: a.managerCookie })).body as { id: string; key: string }[];
    const username = `viewer-${unique()}`;
    const password = testPassword();
    expect((await call(ctx, 'POST', '/api/company/users', { cookie: a.managerCookie, body: { name: 'مشاهد', username, password, roleId: roles.find((r) => r.key === 'viewer')!.id } })).status).toBe(201);
    const first = await login(ctx, username, password);
    const own = testPassword();
    expect((await call(ctx, 'POST', '/api/auth/change-password', { cookie: first, body: { currentPassword: password, newPassword: own } })).status).toBe(204);
    const viewer = await login(ctx, username, own);
    expect((await call(ctx, 'POST', '/api/support/tickets', { cookie: viewer, body: { body: 'المشاهد عنده سؤال' } })).status).toBe(201);

    // One user can't flood the desk (or the database) with messages.
    for (let i = 1; i < SUPPORT_MESSAGES_PER_WINDOW; i++) {
      expect((await call(ctx, 'POST', '/api/support/tickets', { cookie: viewer, body: { body: `سؤال رقم ${i}` } })).status).toBe(201);
    }
    expect((await call(ctx, 'POST', '/api/support/tickets', { cookie: viewer, body: { body: 'سؤال زيادة' } })).body).toEqual({ error: 'support.tooMany' });
    expect((await call(ctx, 'POST', '/api/support/tickets', { cookie: a.managerCookie, body: { body: 'المدير لسه يقدر يكتب' } })).status).toBe(201);
  }, 60_000);
});
