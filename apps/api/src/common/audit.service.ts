import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@zatca/db';
import { DatabaseService } from './database.service.js';

export interface AuditEntry {
  tenantId: string | null;
  actorId: string | null;
  action: string;
  entityType?: string;
  entityId?: string;
  /** Never put secrets, passwords, tokens or OTPs in here. */
  meta?: Prisma.InputJsonValue;
  ip?: string;
}

/** Append-only audit trail (UPDATE/DELETE are blocked by database triggers). */
@Injectable()
export class AuditService {
  private readonly logger = new Logger('Audit');

  constructor(private readonly db: DatabaseService) {}

  async log(entry: AuditEntry): Promise<void> {
    try {
      await this.db.platform.auditLog.create({ data: entry });
    } catch (error) {
      // Auditing must never break the user's action, but a failure must be visible to operators.
      this.logger.error(`audit write failed for ${entry.action}: ${(error as Error).message}`);
    }
  }
}
