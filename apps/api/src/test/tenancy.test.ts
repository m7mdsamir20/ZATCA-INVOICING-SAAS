import { forTenant, TenantScopeError } from '@zatca/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  branchBody,
  call,
  createCompany,
  createPlatformAdmin,
  createTestContext,
  login,
  testPassword,
  unique,
  type TestCompany,
  type TestContext,
} from './helpers.js';

let ctx: TestContext;
let admin: { cookie: string };
let a: TestCompany;
let b: TestCompany;
let branchA: string;
let userA: string;

beforeAll(async () => {
  ctx = await createTestContext();
  admin = await createPlatformAdmin(ctx);
  a = await createCompany(ctx, admin.cookie);
  b = await createCompany(ctx, admin.cookie);
  branchA = (await call(ctx, 'POST', '/api/company/branches', { cookie: a.managerCookie, body: branchBody('A') })).body.id;
  const roles = (await call(ctx, 'GET', '/api/company/roles', { cookie: a.managerCookie })).body;
  const id = unique();
  userA = (
    await call(ctx, 'POST', '/api/company/users', {
      cookie: a.managerCookie,
      body: {
        name: 'موظف أ',
        username: `emp-${id}`,
        password: testPassword(),
        roleId: roles.find((r: { key: string }) => r.key === 'data_entry').id,
        branchIds: [branchA],
      },
    })
  ).body.id;
});
afterAll(async () => {
  await ctx.close();
});

describe('company isolation (A cannot see or touch B, and vice versa)', () => {
  it('lists only its own branches and users', async () => {
    const branches = (await call(ctx, 'GET', '/api/company/branches', { cookie: b.managerCookie })).body;
    const users = (await call(ctx, 'GET', '/api/company/users', { cookie: b.managerCookie })).body;
    expect(branches.map((x: { id: string }) => x.id)).not.toContain(branchA);
    expect(users.map((x: { id: string }) => x.id)).not.toContain(userA);
  });

  it('offers only its own roles and branches in the user form options', async () => {
    const own = (await call(ctx, 'GET', '/api/company/users/options', { cookie: a.managerCookie })).body;
    const other = (await call(ctx, 'GET', '/api/company/users/options', { cookie: b.managerCookie })).body;
    expect(own.branches.map((x: { id: string }) => x.id)).toContain(branchA);
    expect(other.branches.map((x: { id: string }) => x.id)).not.toContain(branchA);
    const ownRoleIds = new Set(own.roles.map((x: { id: string }) => x.id));
    expect(other.roles.some((x: { id: string }) => ownRoleIds.has(x.id))).toBe(false);
  });

  it('answers 404 (not 403) for another company’s records', async () => {
    for (const [method, url, body] of [
      ['GET', `/api/company/branches/${branchA}`, undefined],
      ['PUT', `/api/company/branches/${branchA}`, branchBody('hijack')],
      ['GET', `/api/company/users/${userA}`, undefined],
      ['PUT', `/api/company/users/${userA}`, { name: 'x x', roleId: 'zzzzzzzzzz', branchIds: [], status: 'ACTIVE' }],
      ['PUT', `/api/company/users/${userA}/password`, { password: 'hijacked-password-1' }],
    ] as const) {
      const res = await call(ctx, method, url, { cookie: b.managerCookie, ...(body ? { body } : {}) });
      expect(res.status, `${method} ${url}`).toBe(404);
    }
    // A's branch is untouched.
    const own = await call(ctx, 'GET', `/api/company/branches/${branchA}`, { cookie: a.managerCookie });
    expect(own.body.nameAr).toBe('فرع A');
  });

  it('refuses to assign another company’s branch to a user', async () => {
    const roles = (await call(ctx, 'GET', '/api/company/roles', { cookie: b.managerCookie })).body;
    const id = unique();
    const res = await call(ctx, 'POST', '/api/company/users', {
      cookie: b.managerCookie,
      body: {
        name: 'دخيل',
        username: `x-${id}`,
        password: testPassword(),
        roleId: roles.find((r: { key: string }) => r.key === 'viewer').id,
        branchIds: [branchA],
      },
    });
    expect(res.status).toBe(400);
    expect(res.body.fields.branchIds).toBe('branches.notFound');
  });

  it('keeps the profile per company', async () => {
    const pa = (await call(ctx, 'GET', '/api/company/profile', { cookie: a.managerCookie })).body;
    const pb = (await call(ctx, 'GET', '/api/company/profile', { cookie: b.managerCookie })).body;
    expect(pa.nameEn).not.toBe(pb.nameEn);
  });
});

describe('platform vs company areas', () => {
  it('hides the platform area from company users (404)', async () => {
    expect((await call(ctx, 'GET', '/api/platform/companies', { cookie: a.managerCookie })).status).toBe(404);
  });

  it('keeps platform admins out of company data', async () => {
    expect((await call(ctx, 'GET', '/api/company/branches', { cookie: admin.cookie })).status).toBe(403);
    expect((await call(ctx, 'GET', '/api/company/users', { cookie: admin.cookie })).status).toBe(403);
  });

  it('suspending a company signs its users out and blocks login', async () => {
    const c = await createCompany(ctx, admin.cookie);
    const res = await call(ctx, 'PATCH', `/api/platform/companies/${c.id}/subscription`, {
      cookie: admin.cookie,
      body: { status: 'SUSPENDED', subscriptionStart: '2026-01-01', subscriptionEnd: '2099-12-31' },
    });
    expect(res.status).toBe(204);
    expect((await call(ctx, 'GET', '/api/auth/me', { cookie: c.managerCookie })).status).toBe(401);
  });
});

describe('forTenant() scoped client', () => {
  it('forces tenantId on create and refuses a mismatching one', async () => {
    const scoped = forTenant(ctx.db, a.id);
    await expect(
      scoped.bankAccount.create({ data: { tenantId: b.id, bankName: 'x', accountName: 'x', iban: 'SA00' } }),
    ).rejects.toBeInstanceOf(TenantScopeError);
  });

  it('refuses models that are not tenant-scoped', async () => {
    const scoped = forTenant(ctx.db, a.id);
    await expect(scoped.session.findMany()).rejects.toBeInstanceOf(TenantScopeError);
    await expect(scoped.tenant.findMany()).rejects.toBeInstanceOf(TenantScopeError);
  });

  it('cannot read another tenant’s row even by primary key', async () => {
    const scoped = forTenant(ctx.db, b.id);
    expect(await scoped.branch.findUnique({ where: { id: branchA } })).toBeNull();
    expect(await scoped.user.count({ where: { id: userA } })).toBe(0);
  });

  it('a company user signs in with the password the manager set', async () => {
    const id = unique();
    const password = testPassword();
    const roles = (await call(ctx, 'GET', '/api/company/roles', { cookie: a.managerCookie })).body;
    await call(ctx, 'POST', '/api/company/users', {
      cookie: a.managerCookie,
      body: {
        name: 'مشاهد',
        username: `v-${id}`,
        password,
        roleId: roles.find((r: { key: string }) => r.key === 'viewer').id,
        branchIds: [branchA],
      },
    });
    const cookie = await login(ctx, `v-${id}`, password);
    const me = (await call(ctx, 'GET', '/api/auth/me', { cookie })).body;
    expect(me.company.id).toBe(a.id);
    expect(me.branches.map((x: { id: string }) => x.id)).toEqual([branchA]);
  });
});
