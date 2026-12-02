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

/**
 * SECURITY.md H1/H2: nobody grants, or takes over, more than they hold.
 * `ua` is a "user admin": users.manage + documents.view + reports.view, on branch B1 only.
 */

let ctx: TestContext;
let co: TestCompany;
let b1: string;
let b2: string;
let roles: { id: string; key: string | null }[];
let userAdminRole: string;
let ua: { id: string; cookie: string };

const roleId = (key: string) => roles.find((r) => r.key === key)!.id;
const USER_ADMIN = { nameAr: 'مسؤول مستخدمين', nameEn: 'User admin', permissions: ['users.manage', 'documents.view', 'reports.view'] };

async function addUser(cookie: string, role: string, branchIds: string[]) {
  const username = `d-${unique()}`;
  const password = testPassword();
  const res = await call(ctx, 'POST', '/api/company/users', {
    cookie,
    body: { name: `user ${username}`, username, password, roleId: role, branchIds },
  });
  return { res, id: res.body?.id as string, username, password };
}

beforeAll(async () => {
  ctx = await createTestContext();
  const admin = await createPlatformAdmin(ctx);
  co = await createCompany(ctx, admin.cookie);
  b1 = (await call(ctx, 'POST', '/api/company/branches', { cookie: co.managerCookie, body: branchBody('D1') })).body.id;
  b2 = (await call(ctx, 'POST', '/api/company/branches', { cookie: co.managerCookie, body: branchBody('D2') })).body.id;
  roles = (await call(ctx, 'GET', '/api/company/roles', { cookie: co.managerCookie })).body;
  userAdminRole = (await call(ctx, 'POST', '/api/company/roles', { cookie: co.managerCookie, body: USER_ADMIN })).body.id;
  const created = await addUser(co.managerCookie, userAdminRole, [b1]);
  expect(created.res.status).toBe(201);
  ua = { id: created.id, cookie: await login(ctx, created.username, created.password) };
});
afterAll(async () => {
  await ctx.close();
});

describe('granting roles and branches (H1)', () => {
  it('a user admin cannot create a company manager', async () => {
    const { res } = await addUser(ua.cookie, roleId('owner'), []);
    expect(res.status).toBe(403);
    expect(res.body.fields.roleId).toBe('user.ownerOnly');
  });

  it('a user admin cannot hand out a role with permissions they lack', async () => {
    const { res } = await addUser(ua.cookie, roleId('reviewer'), [b1]);
    expect(res.status).toBe(403);
    expect(res.body.fields.roleId).toBe('role.beyondOwn');
  });

  it('a user admin cannot hand out a branch they are not on', async () => {
    const { res } = await addUser(ua.cookie, roleId('viewer'), [b1, b2]);
    expect(res.status).toBe(403);
    expect(res.body.fields.branchIds).toBe('branches.beyondOwn');
  });

  it('a user admin can add a user within their own permissions and branches', async () => {
    const { res } = await addUser(ua.cookie, roleId('viewer'), [b1]);
    expect(res.status).toBe(201);
  });

  it('the user form only offers what the caller may grant', async () => {
    const options = (await call(ctx, 'GET', '/api/company/users/options', { cookie: ua.cookie })).body;
    const keys = options.roles.map((r: { key: string | null }) => r.key);
    expect(keys).toContain('viewer');
    expect(keys).not.toContain('owner');
    expect(keys).not.toContain('reviewer');
    expect(options.branches.map((b: { id: string }) => b.id)).toEqual([b1]);
    // The manager still sees everything.
    const all = (await call(ctx, 'GET', '/api/company/users/options', { cookie: co.managerCookie })).body;
    expect(all.roles.map((r: { key: string | null }) => r.key)).toContain('owner');
    expect(all.branches.map((b: { id: string }) => b.id)).toEqual(expect.arrayContaining([b1, b2]));
  });
});

describe('managing more powerful users (H1)', () => {
  it('a user admin cannot edit, disable or reset a company manager — even when there are two', async () => {
    const second = await addUser(co.managerCookie, roleId('owner'), []);
    expect(second.res.status).toBe(201);
    const disable = await call(ctx, 'PUT', `/api/company/users/${second.id}`, {
      cookie: ua.cookie,
      body: { name: 'x manager', roleId: roleId('owner'), branchIds: [], status: 'DISABLED' },
    });
    expect(disable.status).toBe(403);
    expect(disable.body.error).toBe('user.ownerOnly');
    const reset = await call(ctx, 'PUT', `/api/company/users/${second.id}/password`, { cookie: ua.cookie, body: { password: testPassword() } });
    expect(reset.status).toBe(403);
    expect(reset.body.error).toBe('user.ownerOnly');
  });

  it('a user admin cannot take over a user with more permissions or other branches', async () => {
    const reviewer = await addUser(co.managerCookie, roleId('reviewer'), [b1]);
    const otherBranch = await addUser(co.managerCookie, roleId('viewer'), [b2]);
    for (const target of [reviewer, otherBranch]) {
      const reset = await call(ctx, 'PUT', `/api/company/users/${target.id}/password`, { cookie: ua.cookie, body: { password: testPassword() } });
      expect(reset.status).toBe(403);
      expect(reset.body.error).toBe('user.outOfReach');
      const edit = await call(ctx, 'PUT', `/api/company/users/${target.id}`, {
        cookie: ua.cookie,
        body: { name: 'renamed', roleId: roleId('viewer'), branchIds: [b1], status: 'ACTIVE' },
      });
      expect(edit.status).toBe(403);
      // The UI is told up front.
      const shown = (await call(ctx, 'GET', `/api/company/users/${target.id}`, { cookie: ua.cookie })).body;
      expect(shown.manageable).toBe(false);
      expect(shown.role.permissions).toBeUndefined();
    }
    // The original password still works: nothing was changed.
    expect((await call(ctx, 'GET', '/api/auth/me', { cookie: await login(ctx, reviewer.username, reviewer.password) })).status).toBe(200);
  });
});

describe('roles (H2)', () => {
  it('a user admin cannot create a role with permissions they lack', async () => {
    const res = await call(ctx, 'POST', '/api/company/roles', {
      cookie: ua.cookie,
      body: { nameAr: 'دور واسع', nameEn: 'Wide role', permissions: ['users.manage', 'settings.manage'] },
    });
    expect(res.status).toBe(403);
    expect(res.body.fields.permissions).toBe('role.beyondOwn');
  });

  it('nobody but the manager widens the role they work under', async () => {
    const res = await call(ctx, 'PUT', `/api/company/roles/${userAdminRole}`, {
      cookie: ua.cookie,
      body: { ...USER_ADMIN, permissions: [...USER_ADMIN.permissions, 'settings.manage'] },
    });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('role.own');
    expect((await call(ctx, 'GET', '/api/company/bank-account', { cookie: ua.cookie })).status).toBe(403);
  });

  it('a user admin cannot edit or delete a role with permissions they lack', async () => {
    const edit = await call(ctx, 'PUT', `/api/company/roles/${roleId('reviewer')}`, {
      cookie: ua.cookie,
      body: { nameAr: 'مراجع', nameEn: 'Reviewer', permissions: ['documents.view'] },
    });
    expect(edit.status).toBe(403);
    expect(edit.body.error).toBe('role.beyondOwn');
    const spare = (await call(ctx, 'POST', '/api/company/roles', {
      cookie: co.managerCookie,
      body: { nameAr: 'دور فاضي', nameEn: 'Spare', permissions: ['settings.manage'] },
    })).body.id;
    const del = await call(ctx, 'DELETE', `/api/company/roles/${spare}`, { cookie: ua.cookie });
    expect(del.status).toBe(403);
  });

  it('a user admin can create and edit roles within their own permissions', async () => {
    const created = await call(ctx, 'POST', '/api/company/roles', {
      cookie: ua.cookie,
      body: { nameAr: 'قارئ', nameEn: 'Reader', permissions: ['documents.view'] },
    });
    expect(created.status).toBe(201);
    const edited = await call(ctx, 'PUT', `/api/company/roles/${created.body.id}`, {
      cookie: ua.cookie,
      body: { nameAr: 'قارئ', nameEn: 'Reader', permissions: ['documents.view', 'reports.view'] },
    });
    expect(edited.status).toBe(204);
  });

  it('the manager can still do all of it', async () => {
    const res = await call(ctx, 'PUT', `/api/company/roles/${userAdminRole}`, {
      cookie: co.managerCookie,
      body: { ...USER_ADMIN, permissions: [...USER_ADMIN.permissions, 'settings.manage'] },
    });
    expect(res.status).toBe(204);
    expect((await call(ctx, 'GET', '/api/company/bank-account', { cookie: ua.cookie })).status).toBe(200);
  });
});
