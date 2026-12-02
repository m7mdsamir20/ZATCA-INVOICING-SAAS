import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  acceptInvite,
  branchBody,
  call,
  createCompany,
  createPlatformAdmin,
  createTestContext,
  unique,
  type TestCompany,
  type TestContext,
} from './helpers.js';

let ctx: TestContext;
let co: TestCompany;
let branch: string;
let roles: { id: string; key: string | null; isSystem: boolean }[];

const roleId = (key: string) => roles.find((r) => r.key === key)!.id;

async function invite(key: string) {
  const id = unique();
  const username = `${key}-${id}`;
  const email = `${username}@example.test`;
  const res = await call(ctx, 'POST', '/api/company/users', {
    cookie: co.managerCookie,
    body: { name: `user ${key}`, username, email, roleId: roleId(key), branchIds: [branch] },
  });
  expect(res.status).toBe(201);
  return { id: res.body.id as string, cookie: await acceptInvite(ctx, email, username) };
}

beforeAll(async () => {
  ctx = await createTestContext();
  const admin = await createPlatformAdmin(ctx);
  co = await createCompany(ctx, admin.cookie);
  branch = (await call(ctx, 'POST', '/api/company/branches', { cookie: co.managerCookie, body: branchBody('R') })).body.id;
  roles = (await call(ctx, 'GET', '/api/company/roles', { cookie: co.managerCookie })).body;
});
afterAll(async () => {
  await ctx.close();
});

describe('preset roles', () => {
  it('creates the five approved roles with the owner as a locked system role', () => {
    expect(roles.map((r) => r.key).sort()).toEqual(['collector', 'data_entry', 'owner', 'reviewer', 'viewer']);
    expect(roles.find((r) => r.key === 'owner')!.isSystem).toBe(true);
  });

  it('starts every company with a 15% VAT rate', async () => {
    const rates = await ctx.db.taxRate.findMany({ where: { tenantId: co.id } });
    expect(rates.map((r) => r.ratePercent.toString())).toEqual(['15']);
  });

  it('the owner role cannot be edited or deleted', async () => {
    const owner = roleId('owner');
    const put = await call(ctx, 'PUT', `/api/company/roles/${owner}`, {
      cookie: co.managerCookie,
      body: { nameAr: 'x x', nameEn: 'x x', permissions: [] },
    });
    expect(put.status).toBe(403);
    expect((await call(ctx, 'DELETE', `/api/company/roles/${owner}`, { cookie: co.managerCookie })).status).toBe(403);
  });
});

describe('permissions are enforced by the API', () => {
  it('a data-entry user cannot manage users, roles, branches or the company profile', async () => {
    const entry = await invite('data_entry');
    expect((await call(ctx, 'GET', '/api/company/users', { cookie: entry.cookie })).status).toBe(403);
    expect((await call(ctx, 'GET', '/api/company/roles', { cookie: entry.cookie })).status).toBe(403);
    expect((await call(ctx, 'GET', '/api/company/branches', { cookie: entry.cookie })).status).toBe(403);
    const put = await call(ctx, 'PUT', '/api/company/profile', {
      cookie: entry.cookie,
      body: { nameAr: 'x x', nameEn: 'x x', crNumber: '1010101010', city: 'x' },
    });
    expect(put.status).toBe(403);
    // ...but can read the profile (needed for headers / printing).
    expect((await call(ctx, 'GET', '/api/company/profile', { cookie: entry.cookie })).status).toBe(200);
  });

  it('a role change applies on the very next request', async () => {
    const viewer = await invite('viewer');
    expect((await call(ctx, 'GET', '/api/company/users', { cookie: viewer.cookie })).status).toBe(403);

    const custom = await call(ctx, 'POST', '/api/company/roles', {
      cookie: co.managerCookie,
      body: { nameAr: 'مسؤول مستخدمين', nameEn: 'User admin', permissions: ['users.manage'] },
    });
    expect(custom.status).toBe(201);
    const upd = await call(ctx, 'PUT', `/api/company/users/${viewer.id}`, {
      cookie: co.managerCookie,
      body: { name: 'user viewer', roleId: custom.body.id, branchIds: [branch], status: 'ACTIVE' },
    });
    expect(upd.status).toBe(204);
    expect((await call(ctx, 'GET', '/api/company/users', { cookie: viewer.cookie })).status).toBe(200);
  });

  it('disabling a user signs them out immediately', async () => {
    const collector = await invite('collector');
    expect((await call(ctx, 'GET', '/api/auth/me', { cookie: collector.cookie })).status).toBe(200);
    const res = await call(ctx, 'PUT', `/api/company/users/${collector.id}`, {
      cookie: co.managerCookie,
      body: { name: 'user collector', roleId: roleId('collector'), branchIds: [branch], status: 'DISABLED' },
    });
    expect(res.status).toBe(204);
    expect((await call(ctx, 'GET', '/api/auth/me', { cookie: collector.cookie })).status).toBe(401);
  });

  it('rejects unknown permissions in a role', async () => {
    const res = await call(ctx, 'POST', '/api/company/roles', {
      cookie: co.managerCookie,
      body: { nameAr: 'سيء', nameEn: 'Bad', permissions: ['everything.admin'] },
    });
    expect(res.status).toBe(400);
  });
});

describe('the company always keeps a manager', () => {
  it('the manager cannot demote or disable themselves', async () => {
    const me = (await call(ctx, 'GET', '/api/auth/me', { cookie: co.managerCookie })).body;
    const res = await call(ctx, 'PUT', `/api/company/users/${me.id}`, {
      cookie: co.managerCookie,
      body: { name: me.name, roleId: roleId('viewer'), branchIds: [branch], status: 'ACTIVE' },
    });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('user.selfLockout');
  });

  it('a role in use cannot be deleted', async () => {
    const res = await call(ctx, 'DELETE', `/api/company/roles/${roleId('data_entry')}`, { cookie: co.managerCookie });
    expect(res.status).toBe(409);
  });
});

describe('validation', () => {
  it('rejects a malformed VAT number when creating a company', async () => {
    const admin = await createPlatformAdmin(ctx);
    const res = await call(ctx, 'POST', '/api/platform/companies', {
      cookie: admin.cookie,
      body: {
        nameAr: 'شركة',
        nameEn: 'Co',
        vatNumber: '123',
        crNumber: '1010101010',
        subscriptionStart: '2026-01-01',
        subscriptionEnd: '2027-01-01',
        manager: { name: 'مدير', username: `m-${unique()}`, email: `m-${unique()}@example.test` },
      },
    });
    expect(res.status).toBe(400);
    expect(res.body.fields.vatNumber).toBe('vatNumber.invalid');
  });

  it('rejects duplicate usernames across the platform', async () => {
    const res = await call(ctx, 'POST', '/api/company/users', {
      cookie: co.managerCookie,
      body: { name: 'dup', username: co.managerUsername, email: `d-${unique()}@example.test`, roleId: roleId('viewer'), branchIds: [branch] },
    });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('username.taken');
  });
});
