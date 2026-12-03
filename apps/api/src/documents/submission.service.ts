import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { Prisma } from '@zatca/db';
import { ZatcaClient, type DocumentResult, type ZatcaMessage } from '@zatca/zatca';
import { AuditService } from '../common/audit.service.js';
import { DatabaseService } from '../common/database.service.js';
import { SecretBox } from '../common/secret-box.js';
import { CONFIG, type AppConfig } from '../config.js';
import { UnitVault } from '../zatca/unit-vault.js';

/** How long one sender holds a document (a second process skips it meanwhile). */
const CLAIM_MS = 2 * 60_000;
/** How often issued documents still waiting for ZATCA are looked at. */
const SWEEP_MS = 30_000;
const SWEEP_BATCH = 20;

/** 1, 2, 4 … minutes after each failed try, at most an hour (reporting is due within 24 hours). */
export const retryDelayMs = (attempts: number) => Math.min(60_000 * 2 ** Math.max(attempts - 1, 0), 3_600_000);

const short = (messages: ZatcaMessage[]) => messages.slice(0, 20).map((m) => ({ code: m.code ?? null, message: m.message.slice(0, 500) }));
const json = (messages: ZatcaMessage[]) => (messages.length ? (short(messages) as Prisma.InputJsonValue) : Prisma.DbNull);

/**
 * The outbox (CLAUDE.md §4): an ISSUED document is saved together with "send it now"
 * (nextAttemptAt) in the approval transaction, so nothing is lost if the process stops. This
 * sends it — clearance for tax invoices (reporting when ZATCA answers 303), reporting for
 * simplified ones — and records ZATCA's verdict. "Try later" answers (network, 429, 5xx) are
 * retried with backoff by the periodic sweep, in this process for now (no Redis yet).
 */
@Injectable()
export class SubmissionService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('ZatcaSubmission');
  private timer?: NodeJS.Timeout;
  private sweeping = false;
  /** Background sends in progress (tests wait for them). */
  readonly inFlight = new Set<Promise<void>>();

  constructor(
    @Inject(CONFIG) private readonly config: AppConfig,
    private readonly db: DatabaseService,
    private readonly box: SecretBox,
    private readonly audit: AuditService,
  ) {}

  onModuleInit(): void {
    if (this.config.NODE_ENV === 'test') return; // tests call sweep() themselves
    this.timer = setInterval(() => void this.sweep(), SWEEP_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private client(): ZatcaClient {
    return new ZatcaClient({
      env: this.config.ZATCA_ENV,
      ...(this.config.ZATCA_BASE_URL ? { baseUrl: this.config.ZATCA_BASE_URL } : {}),
    });
  }

  background(tenantId: string, id: string): void {
    const run = this.submit(tenantId, id).finally(() => this.inFlight.delete(run));
    this.inFlight.add(run);
  }

  /**
   * Sends every document whose next try is due. This is a system job with no request and no
   * tenant: it reads only ids and tenant ids across companies, and each document is then handled
   * through its own company's scoped client.
   */
  async sweep(now = new Date()): Promise<number> {
    if (this.sweeping) return 0;
    this.sweeping = true;
    try {
      const due = await this.db.platform.document.findMany({
        where: { status: 'ISSUED', nextAttemptAt: { lte: now }, OR: [{ claimedUntil: null }, { claimedUntil: { lt: now } }] },
        select: { id: true, tenantId: true },
        orderBy: { nextAttemptAt: 'asc' },
        take: SWEEP_BATCH,
      });
      for (const doc of due) await this.submit(doc.tenantId, doc.id);
      return due.length;
    } catch (err) {
      this.logger.error(`sweep failed: ${(err as Error).message}`);
      return 0;
    } finally {
      this.sweeping = false;
    }
  }

  /** One try for one document. Never throws: the outcome is saved on the document. */
  async submit(tenantId: string, id: string): Promise<void> {
    const db = this.db.tenant(tenantId);
    const now = new Date();
    const claimed = await db.document.updateMany({
      where: { id, status: 'ISSUED', OR: [{ claimedUntil: null }, { claimedUntil: { lt: now } }] },
      data: { claimedUntil: new Date(now.getTime() + CLAIM_MS) },
    });
    if (claimed.count === 0) return;

    let attempts = 0;
    try {
      const doc = await db.document.findFirstOrThrow({
        where: { id },
        select: { profile: true, uuid: true, invoiceHash: true, signedXml: true, egsUnitId: true, attempts: true },
      });
      attempts = doc.attempts + 1;
      const unit = await db.egsUnit.findFirstOrThrow({ where: { id: doc.egsUnitId ?? '' } });
      const vault = UnitVault.open(this.box, UnitVault.context(unit), unit.dekEnc);
      const credentials = { token: vault.open('productionToken', unit.productionTokenEnc ?? ''), secret: vault.open('productionSecret', unit.productionSecretEnc ?? '') };
      const request = { invoiceHash: doc.invoiceHash!, uuid: doc.uuid!, xml: doc.signedXml! };
      const client = this.client();

      let cleared = doc.profile === 'STANDARD';
      let result: DocumentResult = cleared ? await client.clearance(credentials, request) : await client.reporting(credentials, request);
      if (result.useReporting) {
        cleared = false;
        result = await client.reporting(credentials, request);
      }
      await this.record(tenantId, id, attempts, cleared, result);
    } catch (err) {
      // Our own failure (database, vault...): no verdict, try again later.
      this.logger.error(`document ${id}: submission failed: ${(err as Error).message}`);
      await db.document
        .updateMany({
          where: { id, status: 'ISSUED' },
          data: { claimedUntil: null, attempts: { increment: 1 }, nextAttemptAt: new Date(Date.now() + retryDelayMs(attempts || 1)) },
        })
        .catch(() => undefined);
    }
  }

  private async record(tenantId: string, id: string, attempts: number, cleared: boolean, result: DocumentResult) {
    const db = this.db.tenant(tenantId);
    const now = new Date();
    const common = { attempts, zatcaStatus: result.status, zatcaWarnings: json(result.warnings), zatcaErrors: json(result.errors), claimedUntil: null };
    let data: Prisma.DocumentUpdateManyMutationInput;
    let action: string | null = null;
    if (result.accepted) {
      data = { ...common, status: cleared ? 'CLEARED' : 'REPORTED', decidedAt: now, nextAttemptAt: null, ...(cleared && result.clearedXml ? { clearedXml: result.clearedXml } : {}) };
      action = cleared ? 'document.cleared' : 'document.reported';
    } else if (!result.retry) {
      data = { ...common, status: 'REJECTED', decidedAt: now, nextAttemptAt: null };
      action = 'document.rejected';
    } else {
      data = { ...common, nextAttemptAt: new Date(now.getTime() + retryDelayMs(attempts)) };
    }
    await db.document.updateMany({ where: { id, status: 'ISSUED' }, data });
    if (action) {
      await this.audit.log({
        tenantId,
        actorId: null,
        action,
        entityType: 'Document',
        entityId: id,
        meta: { status: result.status, warnings: result.warnings.length, errors: result.errors.map((e) => e.code).filter(Boolean).slice(0, 20) as string[] },
      });
    }
  }
}
