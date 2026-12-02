import { generateToken } from '@zatca/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { base32Encode, totpCode } from '../auth/totp.js';
import { SecretBox } from '../common/secret-box.js';
import { call, codeFor, createPlatformAdmin, createTestContext, startMfaLogin, type TestContext } from './helpers.js';

/** SECURITY.md H3: platform administrators sign in with a password AND an authenticator code. */

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestContext();
});
afterAll(async () => {
  await ctx.close();
});

describe('TOTP and encryption primitives', () => {
  it('matches the RFC 6238 SHA-1 test vectors', () => {
    const secret = base32Encode(Buffer.from('12345678901234567890'));
    expect(totpCode(secret, Math.floor(59 / 30), 8)).toBe('94287082');
    expect(totpCode(secret, Math.floor(1111111109 / 30), 8)).toBe('07081804');
    expect(totpCode(secret, Math.floor(2000000000 / 30), 8)).toBe('69279037');
  });

  it('seals secrets so they only open in their own context and untouched', () => {
    const box = ctx.app.get(SecretBox);
    const sealed = box.seal('JBSWY3DPEHPK3PXP', 'totp:user-1');
    expect(sealed).not.toContain('JBSWY3DPEHPK3PXP');
    expect(box.open(sealed, 'totp:user-1')).toBe('JBSWY3DPEHPK3PXP');
    expect(() => box.open(sealed, 'totp:user-2')).toThrow();
    const [v, iv, tag, ct] = sealed.split('.');
    const flipped = `${v}.${iv}.${tag}.${ct!.slice(0, -2)}${ct!.endsWith('A') ? 'B' : 'A'}${ct!.slice(-1)}`;
    expect(() => box.open(flipped, 'totp:user-1')).toThrow();
  });
});

describe('first sign-in of a platform admin: set up the authenticator', () => {
  it('gives no session after the password; setup needs one valid code and returns recovery codes', async () => {
    const admin = await createPlatformAdmin(ctx, { enrolled: false });
    const step1 = await call(ctx, 'POST', '/api/auth/login', { body: { login: admin.username, password: admin.password } });
    expect(step1.status).toBe(200);
    expect(step1.body).toEqual({ next: 'enroll' });
    expect(step1.cookies.sid).toBeUndefined();
    const mfaCookie = `mfa=${step1.cookies.mfa}`;

    const first = await call(ctx, 'POST', '/api/auth/login/enroll', { cookie: mfaCookie });
    expect(first.status).toBe(200);
    expect(first.body.qrDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(first.body.otpauthUrl).toContain(`otpauth://totp/localhost%3A3000:${admin.username}?`);
    const again = await call(ctx, 'POST', '/api/auth/login/enroll', { cookie: mfaCookie });
    expect(again.body.secret).toBe(first.body.secret);
    const secret = String(first.body.secret).replace(/ /g, '');

    const wrong = await call(ctx, 'POST', '/api/auth/login/enroll/confirm', { cookie: mfaCookie, body: { code: '000000' === codeFor(secret) ? '111111' : '000000' } });
    expect(wrong.status).toBe(400);
    expect(wrong.body.fields.code).toBe('mfa.invalid');

    const ok = await call(ctx, 'POST', '/api/auth/login/enroll/confirm', { cookie: mfaCookie, body: { code: codeFor(secret) } });
    expect(ok.status).toBe(200);
    expect(ok.body.next).toBe('done');
    expect(ok.body.recoveryCodes).toHaveLength(10);
    expect(ok.body.recoveryCodes[0]).toMatch(/^[A-Z2-7]{4}(-[A-Z2-7]{4}){3}$/);
    expect(ok.cookies.mfa).toBe('');
    const me = await call(ctx, 'GET', '/api/auth/me', { cookie: `sid=${ok.cookies.sid}` });
    expect(me.body.isPlatformAdmin).toBe(true);

    const row = await ctx.db.user.findUniqueOrThrow({ where: { id: admin.id } });
    expect(row.totpEnabledAt).not.toBeNull();
    expect(row.totpSecretEnc).not.toContain(secret);
    expect(await ctx.db.recoveryCode.count({ where: { userId: admin.id } })).toBe(10);
  });

  it('hands out one secret even when setup is requested twice at the same moment', async () => {
    const admin = await createPlatformAdmin(ctx, { enrolled: false });
    const { mfaCookie } = await startMfaLogin(ctx, admin.username, admin.password);
    const [a, b] = await Promise.all([
      call(ctx, 'POST', '/api/auth/login/enroll', { cookie: mfaCookie }),
      call(ctx, 'POST', '/api/auth/login/enroll', { cookie: mfaCookie }),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(a.body.secret).toBe(b.body.secret);
  });

  it('refuses the setup endpoints without the password step', async () => {
    const none = await call(ctx, 'POST', '/api/auth/login/enroll');
    expect(none.status).toBe(401);
    expect(none.body.error).toBe('auth.mfaExpired');
    const bogus = await call(ctx, 'POST', '/api/auth/login/totp', { cookie: `mfa=${generateToken().token}`, body: { code: '123456' } });
    expect(bogus.status).toBe(401);
  });

  it('refuses a platform admin session created before 2FA', async () => {
    const admin = await createPlatformAdmin(ctx, { enrolled: false });
    const { token, hash } = generateToken();
    await ctx.db.session.create({ data: { id: hash, userId: admin.id, expiresAt: new Date(Date.now() + 3600_000) } });
    expect((await call(ctx, 'GET', '/api/auth/me', { cookie: `sid=${token}` })).status).toBe(401);
  });
});

describe('signing in with the authenticator', () => {
  it('needs the code after the password, and a code works only once', async () => {
    const admin = await createPlatformAdmin(ctx);
    const { mfaCookie, next } = await startMfaLogin(ctx, admin.username, admin.password);
    expect(next).toBe('totp');
    // The current code was already used by createPlatformAdmin's own sign-in.
    const replay = await call(ctx, 'POST', '/api/auth/login/totp', { cookie: mfaCookie, body: { code: codeFor(admin.secret) } });
    expect(replay.status).toBe(400);
    const fresh = await call(ctx, 'POST', '/api/auth/login/totp', { cookie: mfaCookie, body: { code: codeFor(admin.secret, 1) } });
    expect(fresh.status).toBe(200);
    expect(fresh.cookies.sid).toBeTruthy();
  });

  it('accepts each recovery code once', async () => {
    const admin = await createPlatformAdmin(ctx, { enrolled: false });
    const { mfaCookie } = await startMfaLogin(ctx, admin.username, admin.password);
    const secret = String((await call(ctx, 'POST', '/api/auth/login/enroll', { cookie: mfaCookie })).body.secret).replace(/ /g, '');
    const codes: string[] = (await call(ctx, 'POST', '/api/auth/login/enroll/confirm', { cookie: mfaCookie, body: { code: codeFor(secret) } })).body.recoveryCodes;

    const first = await startMfaLogin(ctx, admin.username, admin.password);
    const used = await call(ctx, 'POST', '/api/auth/login/totp', { cookie: first.mfaCookie, body: { code: codes[3]!.toLowerCase() } });
    expect(used.status).toBe(200);
    const second = await startMfaLogin(ctx, admin.username, admin.password);
    const reused = await call(ctx, 'POST', '/api/auth/login/totp', { cookie: second.mfaCookie, body: { code: codes[3] } });
    expect(reused.status).toBe(400);
  });

  it('wrong codes count toward the lockout; after 5 the step expires and this device is locked', async () => {
    const admin = await createPlatformAdmin(ctx);
    const ip = '198.51.100.20';
    const { mfaCookie } = await startMfaLogin(ctx, admin.username, admin.password, ip);
    const valid = new Set([-1, 0, 1].map((o) => codeFor(admin.secret, o)));
    const wrongCode = ['000000', '111111', '222222', '333333'].find((c) => !valid.has(c))!;
    const statuses: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      statuses.push((await call(ctx, 'POST', '/api/auth/login/totp', { cookie: mfaCookie, body: { code: wrongCode }, ip })).status);
    }
    expect(statuses).toEqual([400, 400, 400, 400, 401]);
    const locked = await call(ctx, 'POST', '/api/auth/login', { body: { login: admin.username, password: admin.password }, ip });
    expect(locked.status).toBe(429);
    expect(locked.body.error).toBe('auth.locked');
    // The real admin, elsewhere, is not locked out by someone else's guesses.
    const elsewhere = await startMfaLogin(ctx, admin.username, admin.password, '198.51.100.21');
    expect(elsewhere.next).toBe('totp');
  });
});
