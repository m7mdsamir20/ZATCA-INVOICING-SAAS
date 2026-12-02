import { createHash, randomBytes } from 'node:crypto';

/** 256-bit random token for cookies and one-time links. Only its SHA-256 is ever stored. */
export function generateToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashToken(token) };
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export const INVITE_TTL_HOURS = 72;
export const RESET_TTL_HOURS = 1;

/**
 * The token travels in the URL fragment (#token=…): browsers never send fragments to servers,
 * so it stays out of access logs and Referer headers.
 */
export function setPasswordUrl(appOrigin: string, token: string): string {
  return `${appOrigin.replace(/\/$/, '')}/set-password#token=${token}`;
}
