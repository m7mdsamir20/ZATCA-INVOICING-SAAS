import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../auth/password.js';
import { call, createTestContext, login, testPassword, unique, type TestContext } from './helpers.js';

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

describe('set-password links', () => {
  it('are single-use and revoke existing sessions', async () => {
    const id = unique();
    const user = await ctx.db.user.create({
      data: { name: 'Invitee', username: `inv-${id}`, email: `inv-${id}@example.test`, isPlatformAdmin: true },
    });
    // Issue an invite through the service path used by the app.
    const { AuthService } = await import('../auth/auth.service.js');
    await ctx.app.get(AuthService).sendPasswordLink(user.id, 'INVITE');
    const token = ctx.mailer.tokenFor(user.email);
    expect(ctx.mailer.sent.at(-1)?.text).toContain('/set-password#token=');

    const password = testPassword();
    expect((await call(ctx, 'POST', '/api/auth/set-password', { body: { token, password } })).status).toBe(204);
    const again = await call(ctx, 'POST', '/api/auth/set-password', { body: { token, password: testPassword() } });
    expect(again.status).toBe(400);
    expect(again.body.error).toBe('token.invalid');

    const cookie = await login(ctx, user.username, password);
    await ctx.app.get(AuthService).sendPasswordLink(user.id, 'RESET');
    const reset = ctx.mailer.tokenFor(user.email);
    expect((await call(ctx, 'POST', '/api/auth/set-password', { body: { token: reset, password: testPassword() } })).status).toBe(204);
    expect((await call(ctx, 'GET', '/api/auth/me', { cookie })).status).toBe(401);
  });

  it('enforces the password length policy', async () => {
    const res = await call(ctx, 'POST', '/api/auth/set-password', { body: { token: 'a'.repeat(43), password: 'short' } });
    expect(res.status).toBe(400);
    expect(res.body.fields.password).toBe('password.tooShort');
  });
});

describe('audit log', () => {
  it('is append-only at the database level', async () => {
    const row = await ctx.db.auditLog.create({ data: { action: 'test.audit' } });
    await expect(ctx.db.auditLog.update({ where: { id: row.id }, data: { action: 'tampered' } })).rejects.toThrow();
    await expect(ctx.db.auditLog.delete({ where: { id: row.id } })).rejects.toThrow();
  });
});
