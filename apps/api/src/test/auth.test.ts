import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../auth/password.js';
import {
  branchBody,
  call,
  createCompany,
  createPlatformAdmin,
  createTestContext,
  login,
  testPassword,
  unique,
  type TestContext,
} from './helpers.js';

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestContext();
});
afterAll(async () => {
  await ctx.close();
});

async function activeUser() {
  const id = unique();
  const password = testPassword();
  await ctx.db.user.create({
    data: {
      name: 'Auth test',
      username: `auth-${id}`,
      email: `auth-${id}@example.test`,
      isPlatformAdmin: true,
      status: 'ACTIVE',
      passwordHash: await hashPassword(password),
    },
  });
  return { username: `auth-${id}`, email: `auth-${id}@example.test`, password };
}

describe('login / session', () => {
  it('sets an httpOnly SameSite=Lax cookie and /me works; logout revokes the session', async () => {
    const user = await activeUser();
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { origin: 'http://localhost:3000', 'content-type': 'application/json' },
      payload: JSON.stringify({ login: user.username, password: user.password }),
    });
    expect(res.statusCode).toBe(204);
    const raw = String(res.headers['set-cookie']);
    expect(raw).toMatch(/HttpOnly/i);
    expect(raw).toMatch(/SameSite=Lax/i);
    const cookie = raw.split(';')[0]!;

    const me = await call(ctx, 'GET', '/api/auth/me', { cookie });
    expect(me.status).toBe(200);
    expect(me.body.username).toBe(user.username);
    expect(JSON.stringify(me.body)).not.toMatch(/passwordHash/);

    expect((await call(ctx, 'POST', '/api/auth/logout', { cookie })).status).toBe(204);
    expect((await call(ctx, 'GET', '/api/auth/me', { cookie })).status).toBe(401);
  });

  it('accepts login by email as well as username', async () => {
    const user = await activeUser();
    await expect(login(ctx, user.email, user.password)).resolves.toMatch(/^sid=/);
  });

  it('gives the same answer for an unknown user and a wrong password', async () => {
    const user = await activeUser();
    const unknown = await call(ctx, 'POST', '/api/auth/login', { body: { login: 'no-such-user', password: 'x' } });
    const wrong = await call(ctx, 'POST', '/api/auth/login', { body: { login: user.username, password: 'wrong' } });
    expect(unknown.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(unknown.body).toEqual(wrong.body);
  });

  it('locks the account after 5 wrong passwords, even for the right password', async () => {
    const user = await activeUser();
    for (let i = 0; i < 5; i++) {
      await call(ctx, 'POST', '/api/auth/login', { body: { login: user.username, password: 'wrong' } });
    }
    const res = await call(ctx, 'POST', '/api/auth/login', { body: { login: user.username, password: user.password } });
    expect(res.status).toBe(429);
    expect(res.body.error).toBe('auth.locked');
  });

  it('rate-limits credential attempts from one IP', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) {
      const res = await call(ctx, 'POST', '/api/auth/login', { body: { login: 'nobody', password: 'y' }, ip: '192.0.2.77' });
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses.slice(10)).toEqual([429, 429]);
  });
});

describe('CSRF protection', () => {
  it('rejects state-changing requests without our Origin', async () => {
    const noOrigin = await call(ctx, 'POST', '/api/auth/login', { body: { login: 'x', password: 'y' }, origin: null });
    const evil = await call(ctx, 'POST', '/api/auth/login', { body: { login: 'x', password: 'y' }, origin: 'https://evil.example' });
    expect(noOrigin.status).toBe(403);
    expect(evil.status).toBe(403);
  });

  it('rejects non-JSON bodies (HTML form posts)', async () => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { origin: 'http://localhost:3000', 'content-type': 'application/x-www-form-urlencoded' },
      payload: 'login=x&password=y',
    });
    expect(res.statusCode).toBe(415);
  });
});

describe('passwords (no email: set by the account creator, changed by the user)', () => {
  it('lets a user change their own password and signs out their other sessions only', async () => {
    const user = await activeUser();
    const current = await login(ctx, user.username, user.password);
    const other = await login(ctx, user.username, user.password);

    const wrong = await call(ctx, 'POST', '/api/auth/change-password', {
      cookie: current,
      body: { currentPassword: 'not-the-password', newPassword: testPassword() },
    });
    expect(wrong.status).toBe(400);
    expect(wrong.body.fields.currentPassword).toBe('password.currentWrong');

    const newPassword = testPassword();
    const ok = await call(ctx, 'POST', '/api/auth/change-password', {
      cookie: current,
      body: { currentPassword: user.password, newPassword },
    });
    expect(ok.status).toBe(204);
    expect((await call(ctx, 'GET', '/api/auth/me', { cookie: current })).status).toBe(200);
    expect((await call(ctx, 'GET', '/api/auth/me', { cookie: other })).status).toBe(401);
    await expect(login(ctx, user.username, user.password)).rejects.toThrow();
    await expect(login(ctx, user.username, newPassword)).resolves.toMatch(/^sid=/);
  });

  it('enforces the password length policy', async () => {
    const user = await activeUser();
    const cookie = await login(ctx, user.username, user.password);
    const res = await call(ctx, 'POST', '/api/auth/change-password', {
      cookie,
      body: { currentPassword: user.password, newPassword: 'short' },
    });
    expect(res.status).toBe(400);
    expect(res.body.fields.newPassword).toBe('password.tooShort');
  });

  it('requires a session to change a password', async () => {
    const res = await call(ctx, 'POST', '/api/auth/change-password', {
      body: { currentPassword: 'x', newPassword: testPassword() },
    });
    expect(res.status).toBe(401);
  });

  it('lets a company manager set a user’s password, which signs that user out', async () => {
    const admin = await createPlatformAdmin(ctx);
    const co = await createCompany(ctx, admin.cookie);
    const branch = (await call(ctx, 'POST', '/api/company/branches', { cookie: co.managerCookie, body: branchBody('P') })).body.id;
    const roles = (await call(ctx, 'GET', '/api/company/roles', { cookie: co.managerCookie })).body;
    const username = `pw-${unique()}`;
    const first = testPassword();
    const created = await call(ctx, 'POST', '/api/company/users', {
      cookie: co.managerCookie,
      body: { name: 'موظف', username, password: first, roleId: roles.find((r: { key: string }) => r.key === 'viewer').id, branchIds: [branch] },
    });
    expect(created.status).toBe(201);
    const userCookie = await login(ctx, username, first);

    // A user without users.manage cannot set anyone's password, not even through the same route.
    const denied = await call(ctx, 'PUT', `/api/company/users/${created.body.id}/password`, {
      cookie: userCookie,
      body: { password: testPassword() },
    });
    expect(denied.status).toBe(403);

    const second = testPassword();
    const set = await call(ctx, 'PUT', `/api/company/users/${created.body.id}/password`, {
      cookie: co.managerCookie,
      body: { password: second },
    });
    expect(set.status).toBe(204);
    expect((await call(ctx, 'GET', '/api/auth/me', { cookie: userCookie })).status).toBe(401);
    await expect(login(ctx, username, second)).resolves.toMatch(/^sid=/);
  });

  it('only a company manager may set a company manager’s password', async () => {
    const admin = await createPlatformAdmin(ctx);
    const co = await createCompany(ctx, admin.cookie);
    const branch = (await call(ctx, 'POST', '/api/company/branches', { cookie: co.managerCookie, body: branchBody('Q') })).body.id;
    const role = await call(ctx, 'POST', '/api/company/roles', {
      cookie: co.managerCookie,
      body: { nameAr: 'مسؤول مستخدمين', nameEn: 'User admin', permissions: ['users.manage'] },
    });
    expect(role.status).toBe(201);
    const username = `ua-${unique()}`;
    const password = testPassword();
    await call(ctx, 'POST', '/api/company/users', {
      cookie: co.managerCookie,
      body: { name: 'مسؤول', username, password, roleId: role.body.id, branchIds: [branch] },
    });
    const userAdmin = await login(ctx, username, password);
    const users = (await call(ctx, 'GET', '/api/company/users', { cookie: co.managerCookie })).body;
    const owner = users.find((u: { role: { key: string } | null }) => u.role?.key === 'owner');

    const res = await call(ctx, 'PUT', `/api/company/users/${owner.id}/password`, {
      cookie: userAdmin,
      body: { password: testPassword() },
    });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('user.ownerOnly');
    expect((await call(ctx, 'GET', '/api/auth/me', { cookie: co.managerCookie })).status).toBe(200);
  });

  it('lets the platform admin set a company manager’s password, scoped to that company', async () => {
    const admin = await createPlatformAdmin(ctx);
    const a = await createCompany(ctx, admin.cookie);
    const b = await createCompany(ctx, admin.cookie);
    const managerId = (await call(ctx, 'GET', `/api/platform/companies/${a.id}`, { cookie: admin.cookie })).body.managers[0].id;

    const wrongCompany = await call(ctx, 'PUT', `/api/platform/companies/${b.id}/managers/${managerId}/password`, {
      cookie: admin.cookie,
      body: { password: testPassword() },
    });
    expect(wrongCompany.status).toBe(404);

    const notAdmin = await call(ctx, 'PUT', `/api/platform/companies/${a.id}/managers/${managerId}/password`, {
      cookie: b.managerCookie,
      body: { password: testPassword() },
    });
    expect([403, 404]).toContain(notAdmin.status);

    const password = testPassword();
    const ok = await call(ctx, 'PUT', `/api/platform/companies/${a.id}/managers/${managerId}/password`, {
      cookie: admin.cookie,
      body: { password },
    });
    expect(ok.status).toBe(204);
    expect((await call(ctx, 'GET', '/api/auth/me', { cookie: a.managerCookie })).status).toBe(401);
    await expect(login(ctx, a.managerUsername, password)).resolves.toMatch(/^sid=/);
  });
});

describe('audit log', () => {
  it('is append-only at the database level', async () => {
    const row = await ctx.db.auditLog.create({ data: { action: 'test.audit' } });
    await expect(ctx.db.auditLog.update({ where: { id: row.id }, data: { action: 'tampered' } })).rejects.toThrow();
    await expect(ctx.db.auditLog.delete({ where: { id: row.id } })).rejects.toThrow();
  });
});
