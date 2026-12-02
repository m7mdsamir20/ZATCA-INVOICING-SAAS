import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { branchBody, call, createCompany, createPlatformAdmin, createTestContext, login, testPassword, unique, type TestCompany, type TestContext } from './helpers.js';

let ctx: TestContext;
let a: TestCompany;
let b: TestCompany;

/** A real 1×1 PNG and a minimal JPEG header: enough for the type check. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(60, 1)]);
const dataUrl = (mime: string, bytes: Buffer) => `data:${mime};base64,${bytes.toString('base64')}`;

beforeAll(async () => {
  ctx = await createTestContext();
  const admin = await createPlatformAdmin(ctx);
  a = await createCompany(ctx, admin.cookie);
  b = await createCompany(ctx, admin.cookie);
});
afterAll(async () => {
  await ctx.close();
});

describe('company logo', () => {
  it('uploads, serves, replaces and removes the logo of the own company only', async () => {
    expect((await call(ctx, 'GET', '/api/company/logo', { cookie: a.managerCookie })).status).toBe(404);

    const put = await call(ctx, 'PUT', '/api/company/logo', { cookie: a.managerCookie, body: { dataUrl: dataUrl('image/png', PNG) } });
    expect(put.status).toBe(200);
    const profile = await call(ctx, 'GET', '/api/company/profile', { cookie: a.managerCookie });
    expect(profile.body.logoUpdatedAt).toBeTruthy();

    const got = await ctx.app.inject({ method: 'GET', url: '/api/company/logo', headers: { cookie: a.managerCookie } });
    expect(got.statusCode).toBe(200);
    expect(got.headers['content-type']).toBe('image/png');
    expect(got.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.from(got.rawPayload).equals(PNG)).toBe(true);

    // Company B sees nothing of A's logo.
    expect((await call(ctx, 'GET', '/api/company/logo', { cookie: b.managerCookie })).status).toBe(404);
    expect((await call(ctx, 'GET', '/api/company/profile', { cookie: b.managerCookie })).body.logoUpdatedAt).toBeNull();

    // A JPEG labelled as PNG is stored as what it really is.
    await call(ctx, 'PUT', '/api/company/logo', { cookie: a.managerCookie, body: { dataUrl: dataUrl('image/png', JPEG) } });
    const replaced = await ctx.app.inject({ method: 'GET', url: '/api/company/logo', headers: { cookie: a.managerCookie } });
    expect(replaced.headers['content-type']).toBe('image/jpeg');

    expect((await call(ctx, 'DELETE', '/api/company/logo', { cookie: a.managerCookie })).status).toBe(204);
    expect((await call(ctx, 'GET', '/api/company/logo', { cookie: a.managerCookie })).status).toBe(404);
    const actions = await ctx.db.auditLog.findMany({ where: { tenantId: a.id, action: { startsWith: 'company.logo' } }, select: { action: true } });
    expect(actions.map((x) => x.action).sort()).toEqual(['company.logo_removed', 'company.logo_saved', 'company.logo_saved']);
  });

  it('refuses SVG, other files disguised as images, and files over 512 KB', async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const html = Buffer.from('<html><script>alert(1)</script></html>');
    for (const body of [
      { dataUrl: dataUrl('image/svg+xml', svg) },
      { dataUrl: dataUrl('image/png', svg) },
      { dataUrl: dataUrl('image/png', html) },
      { dataUrl: 'https://example.com/logo.png' },
      { dataUrl: dataUrl('image/png', Buffer.alloc(0)) },
    ]) {
      const res = await call(ctx, 'PUT', '/api/company/logo', { cookie: a.managerCookie, body });
      expect(res.status).toBe(400);
      expect(res.body.fields.logo).toBe('logo.type');
    }
    const big = Buffer.concat([PNG.subarray(0, 8), Buffer.alloc(512 * 1024)]);
    const res = await call(ctx, 'PUT', '/api/company/logo', { cookie: a.managerCookie, body: { dataUrl: dataUrl('image/png', big) } });
    expect(res.status).toBe(400);
    expect(res.body.fields.logo).toBe('logo.tooLarge');
  });

  it('lets any company user see the logo but only settings.manage change it; platform admins neither', async () => {
    await call(ctx, 'PUT', '/api/company/logo', { cookie: a.managerCookie, body: { dataUrl: dataUrl('image/png', PNG) } });
    const branch = (await call(ctx, 'POST', '/api/company/branches', { cookie: a.managerCookie, body: branchBody('L') })).body.id;
    const roles = (await call(ctx, 'GET', '/api/company/roles', { cookie: a.managerCookie })).body;
    const username = `logo-${unique()}`;
    const password = testPassword();
    await call(ctx, 'POST', '/api/company/users', {
      cookie: a.managerCookie,
      body: { name: 'مشاهد', username, password, roleId: roles.find((r: { key: string }) => r.key === 'viewer').id, branchIds: [branch] },
    });
    const viewer = await login(ctx, username, password);
    expect((await call(ctx, 'GET', '/api/company/logo', { cookie: viewer })).status).toBe(200);
    expect((await call(ctx, 'PUT', '/api/company/logo', { cookie: viewer, body: { dataUrl: dataUrl('image/png', PNG) } })).status).toBe(403);
    expect((await call(ctx, 'DELETE', '/api/company/logo', { cookie: viewer })).status).toBe(403);

    const admin = await createPlatformAdmin(ctx);
    expect((await call(ctx, 'GET', '/api/company/logo', { cookie: admin.cookie })).status).toBe(403);
  });
});
