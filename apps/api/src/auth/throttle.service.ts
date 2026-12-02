import { createHash } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@zatca/db';
import { DatabaseService } from '../common/database.service.js';
import { ApiError } from '../common/errors.js';

export type ThrottleRule = { max: number; windowMinutes: number; lockMinutes: number };

/** Wrong passwords / codes from one device (IP) against one account. */
export const SIGN_IN_RULE: ThrottleRule = { max: 5, windowMinutes: 15, lockMinutes: 15 };

/**
 * Counts failures per key — typically "what is attacked" + "from which IP" — and locks just that
 * pair (SECURITY.md M1). Someone guessing passwords from one address can no longer lock the real
 * user out everywhere. Keys are stored only as SHA-256 hashes.
 */
@Injectable()
export class ThrottleService {
  constructor(private readonly db: DatabaseService) {}

  /** 429 `auth.locked` while the key is locked. */
  async assertOpen(key: string): Promise<void> {
    const row = await this.db.platform.loginThrottle.findUnique({ where: { id: hashKey(key) } });
    if (row?.lockedUntil && row.lockedUntil.getTime() > Date.now()) {
      throw new ApiError(HttpStatus.TOO_MANY_REQUESTS, 'auth.locked');
    }
  }

  /** Records one failure; returns true when this failure locked the key. */
  async fail(key: string, rule: ThrottleRule): Promise<boolean> {
    const id = hashKey(key);
    const now = new Date();
    const windowStart = new Date(now.getTime() - rule.windowMinutes * 60_000);
    const row = await this.db.platform.loginThrottle.findUnique({ where: { id } });

    if (!row || row.windowStart < windowStart) {
      // First failure, or the last ones are old: start a new window.
      try {
        await this.db.platform.loginThrottle.upsert({
          where: { id },
          create: { id, failures: 1, windowStart: now },
          update: { failures: 1, windowStart: now, lockedUntil: null },
        });
      } catch (err) {
        // Two first failures at the same moment: the other one created the row, so count this one.
        if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
        await this.db.platform.loginThrottle.update({ where: { id }, data: { failures: { increment: 1 } } });
      }
      void this.sweep();
      return false;
    }

    const updated = await this.db.platform.loginThrottle.update({ where: { id }, data: { failures: { increment: 1 } } });
    if (updated.failures < rule.max) return false;
    await this.db.platform.loginThrottle.update({
      where: { id },
      data: { failures: 0, windowStart: now, lockedUntil: new Date(now.getTime() + rule.lockMinutes * 60_000) },
    });
    return true;
  }

  async clear(key: string): Promise<void> {
    await this.db.platform.loginThrottle.deleteMany({ where: { id: hashKey(key) } });
  }

  /** Old rows are useless; drop them now and then so the table stays small. */
  private async sweep(): Promise<void> {
    if (Math.random() > 0.02) return;
    await this.db.platform.loginThrottle
      .deleteMany({ where: { updatedAt: { lt: new Date(Date.now() - 24 * 3600_000) } } })
      .catch(() => undefined);
  }
}

const hashKey = (key: string) => createHash('sha256').update(key).digest('hex');

/** The sign-in key: the account when it exists, otherwise what was typed (so both lock alike). */
export const signInKey = (subject: { userId: string } | { login: string }, ip: string) =>
  'userId' in subject ? `signin|u:${subject.userId}|${ip}` : `signin|l:${subject.login.toLowerCase()}|${ip}`;
