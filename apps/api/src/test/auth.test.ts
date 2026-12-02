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
  type TestContext,
} from './helpers.js';

let ctx: TestContext;
let adminCookie: string;
beforeAll(async () => {
  ctx = await createTestContext();
  adminCookie = (await createPlatformAdmin(ctx)).cookie;
});
afterAll(async () => {
  await ctx.close();
});

/** A signed-up user with nothing else attached: the manager of a fresh company. */
async function activeUser() {
  const co = await createCompany(ctx, adminCookie);
  return { username: co.managerUsername, email: co.managerEmail, password: co.managerPassword };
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
    expect(res.statusCode).toBe(200);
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

  it('locks this device after 5 wrong passwords, even for the right password, but not the account', async () => {
    const user = await activeUser();
    const ip = '198.51.100.10';
    for (let i = 0; i < 5; i++) {
      // Username and email count together: it is the same account.
      await call(ctx, 'POST', '/api/auth/login', { body: { login: i % 2 ? user.email : user.username, password: 'wrong' }, ip });
    }
    const res = await call(ctx, 'POST', '/api/auth/login', { body: { login: user.username, password: user.password }, ip });
    expect(res.status).toBe(429);
    expect(res.body.error).toBe('auth.locked');
    // SECURITY.md M1: whoever guesses from one address cannot lock the real user out elsewhere.
    await expect(login(ctx, user.username, user.password)).resolves.toMatch(/^sid=/);
  });

  it('locks an unknown login exactly like a real one (the lockout reveals nothing)', async () => {
    const ghost = `ghost-${unique()}`;
    const repeated: string[] = [];
    for (let i = 0; i < 6; i++) {
      repeated.push((await call(ctx, 'POST', '/api/auth/login', { body: { login: ghost, password: 'wrong' }, ip: '198.51.100.12' })).body.error);
    }
    expect(repeated).toEqual(['auth.invalid', 'auth.invalid', 'auth.invalid', 'auth.invalid', 'auth.invalid', 'auth.locked']);
  });

  it('locks the whole account after many failures from many addresses', async () => {
    const user = await activeUser();
    await ctx.db.user.update({ where: { username: user.username }, data: { failedLogins: 29 } });
    await call(ctx, 'POST', '/api/auth/login', { body: { login: user.username, password: 'wrong' } });
    const res = await call(ctx, 'POST', '/api/auth/login', { body: { login: user.username, password: user.password } });
    expect(res.status).toBe(429);
    expect(res.body.error).toBe('auth.locked');
  });

  it('ends a session at its absolute maximum age, however active (SECURITY.md L2)', async () => {
    const user = await activeUser();
    const cookie = await login(ctx, user.username, user.password);
    const [session] = await ctx.db.session.findMany({ where: { user: { username: user.username } }, orderBy: { createdAt: 'desc' }, take: 1 });
    await ctx.db.session.update({
      where: { id: session!.id },
      data: { createdAt: new Date(Date.now() - 8 * 24 * 3600_000), lastSeenAt: new Date() },
    });
    expect((await call(ctx, 'GET', '/api/auth/me', { cookie })).status).toBe(401);
    expect(await ctx.db.session.count({ where: { id: session!.id } })).toBe(0);
  });

  it('rate-limits credential attempts from one IP', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) {
      // A different login each time, so only the per-IP limiter (not the per-login lock) can stop it.
      const res = await call(ctx, 'POST', '/api/auth/login', { body: { login: `nobody-${i}`, password: 'y' }, ip: '192.0.2.77' });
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

  it('limits wrong current passwords per account and device (SECURITY.md L3)', async () => {
    const user = await activeUser();
    const ip = '198.51.100.30';
    const cookie = await login(ctx, user.username, user.password);
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await call(ctx, 'POST', '/api/auth/change-password', {
        cookie,
        ip,
        body: { currentPassword: `wrong-password-${i}`, newPassword: testPassword() },
      });
      statuses.push(res.status);
    }
    expect(statuses).toEqual([400, 400, 400, 400, 400, 429]);
    const right = await call(ctx, 'POST', '/api/auth/change-password', {
      cookie,
      ip,
      body: { currentPassword: user.password, newPassword: testPassword() },
    });
    expect(right.status).toBe(429);
  });

  it('refuses a new password equal to the current one', async () => {
    const user = await activeUser();
    const cookie = await login(ctx, user.username, user.password);
    const res = await call(ctx, 'POST', '/api/auth/change-password', {
      cookie,
      body: { currentPassword: user.password, newPassword: user.password },
    });
    expect(res.status).toBe(400);
    expect(res.body.fields.newPassword).toBe('password.sameAsCurrent');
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

  it('makes the manager choose their own password after the platform admin set one (SECURITY.md M3)', async () => {
    const admin = await createPlatformAdmin(ctx);
    const co = await createCompany(ctx, admin.cookie);
    const managerId = (await call(ctx, 'GET', `/api/platform/companies/${co.id}`, { cookie: admin.cookie })).body.managers[0].id;
    const set = testPassword();
    await call(ctx, 'PUT', `/api/platform/companies/${co.id}/managers/${managerId}/password`, { cookie: admin.cookie, body: { password: set } });

    const cookie = await login(ctx, co.managerUsername, set);
    const me = await call(ctx, 'GET', '/api/auth/me', { cookie });
    expect(me.status).toBe(200);
    expect(me.body.mustChangePassword).toBe(true);
    const blocked = await call(ctx, 'GET', '/api/company/users', { cookie });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error).toBe('password.mustChange');

    const own = testPassword();
    expect((await call(ctx, 'POST', '/api/auth/change-password', { cookie, body: { currentPassword: set, newPassword: own } })).status).toBe(204);
    expect((await call(ctx, 'GET', '/api/auth/me', { cookie })).body.mustChangePassword).toBe(false);
    expect((await call(ctx, 'GET', '/api/company/users', { cookie })).status).toBe(200);
    const audit = await ctx.db.auditLog.findFirst({ where: { action: 'user.password_set', entityId: managerId }, orderBy: { createdAt: 'desc' } });
    expect(audit?.meta).toMatchObject({ mustChange: true });
  });

  it('does not force a change when a company manager sets a user password', async () => {
    const co = await createCompany(ctx, adminCookie);
    const branch = (await call(ctx, 'POST', '/api/company/branches', { cookie: co.managerCookie, body: branchBody('R') })).body.id;
    const roles = (await call(ctx, 'GET', '/api/company/roles', { cookie: co.managerCookie })).body;
    const username = `nf-${unique()}`;
    const password = testPassword();
    await call(ctx, 'POST', '/api/company/users', {
      cookie: co.managerCookie,
      body: { name: 'موظف', username, password, roleId: roles.find((r: { key: string }) => r.key === 'viewer').id, branchIds: [branch] },
    });
    const me = await call(ctx, 'GET', '/api/auth/me', { cookie: await login(ctx, username, password) });
    expect(me.body.mustChangePassword).toBe(false);
  });
});

describe('client address behind our own proxy (SECURITY.md M2)', () => {
  it('rate-limits each browser on its own when calls come through the web server', async () => {
    const hit = (forwardedFor: string) =>
      ctx.app.inject({ method: 'GET', url: '/api/health', remoteAddress: '127.0.0.1', headers: { 'x-forwarded-for': forwardedFor } });
    let last = 0;
    for (let i = 0; i < 301; i++) last = (await hit('203.0.113.40')).statusCode;
    expect(last).toBe(429);
    expect((await hit('203.0.113.41')).statusCode).toBe(200);
  });

  it('ignores X-Forwarded-For from anyone but a local caller', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/api/health', remoteAddress: '192.0.2.200', headers: { 'x-forwarded-for': '203.0.113.40' } });
    expect(res.statusCode).toBe(200);
  });
});

describe('audit log', () => {
  it('is append-only at the database level', async () => {
    const row = await ctx.db.auditLog.create({ data: { action: 'test.audit' } });
    await expect(ctx.db.auditLog.update({ where: { id: row.id }, data: { action: 'tampered' } })).rejects.toThrow();
    await expect(ctx.db.auditLog.delete({ where: { id: row.id } })).rejects.toThrow();
  });
});
