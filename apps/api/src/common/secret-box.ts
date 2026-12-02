import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { CONFIG, type AppConfig } from '../config.js';

const VERSION = 'v1';

/**
 * AES-256-GCM for small secrets kept in the database (2FA secrets now, ZATCA keys in M3).
 * Format: `v1.<iv>.<tag>.<ciphertext>` (base64url). The `context` is bound as additional data,
 * so a ciphertext copied to another row or purpose fails to open.
 * The key comes from DATA_ENCRYPTION_KEY; the version prefix leaves room for key rotation.
 */
@Injectable()
export class SecretBox {
  private readonly key: Buffer;

  constructor(@Inject(CONFIG) config: AppConfig) {
    this.key = Buffer.from(config.DATA_ENCRYPTION_KEY, 'base64');
  }

  seal(plaintext: string, context: string): string {
    return sealWith(this.key, plaintext, context);
  }

  /** Throws when the value was tampered with, belongs to another context, or another key. */
  open(sealed: string, context: string): string {
    return openWith(this.key, sealed, context);
  }
}

/** AES-256-GCM with `key` (32 bytes), in the SecretBox format. Also used with per-unit data keys. */
export function sealWith(key: Buffer, plaintext: string, context: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(context, 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return [VERSION, iv, cipher.getAuthTag(), ciphertext].map((p) => (typeof p === 'string' ? p : p.toString('base64url'))).join('.');
}

export function openWith(key: Buffer, sealed: string, context: string): string {
  const [version, iv, tag, ciphertext] = sealed.split('.');
  if (version !== VERSION || !iv || !tag || ciphertext === undefined) throw new Error('SecretBox: unknown format');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
  decipher.setAAD(Buffer.from(context, 'utf8'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64url')), decipher.final()]).toString('utf8');
}
