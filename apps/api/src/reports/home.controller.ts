import { Controller, Get, Inject } from '@nestjs/common';
import { dec } from '@zatca/zatca';
import type { TenantAuth } from '../auth/auth.types.js';
import { Tenant } from '../auth/decorators.js';
import { DatabaseService } from '../common/database.service.js';
import { riyadhToday } from '../company/tax-rates.controller.js';
import { toDate } from '../documents/documents.service.js';
import { VALID } from '../receipts/balances.js';
import { CONFIG, type AppConfig } from '../config.js';

/** Days before the certificate's end that the warning shows (docs/UI_PLAN.md §3.1). */
const CERT_WARNING_DAYS = 30;

/**
 * The company home (docs/UI_PLAN.md §3.1): the invoice cards for those who see invoices, and the
 * warning when the ZATCA certificate is about to end, for everyone in the company.
 */
@Controller('home')
export class HomeController {
  constructor(
    @Inject(CONFIG) private readonly config: AppConfig,
    private readonly db: DatabaseService,
  ) {}

  @Get()
  async home(@Tenant() auth: TenantAuth) {
    const db = this.db.tenant(auth.tenantId);
    const unit = await db.egsUnit.findFirst({ where: { env: this.config.ZATCA_ENV, step: 'ACTIVE' }, select: { certExpiresAt: true } });
    const expiresAt = unit?.certExpiresAt ?? null;
    const daysLeft = expiresAt ? Math.floor((expiresAt.getTime() - Date.now()) / 86_400_000) : null;
    const certificate = expiresAt && daysLeft !== null && daysLeft <= CERT_WARNING_DAYS ? { expiresAt, daysLeft: Math.max(daysLeft, 0), expired: expiresAt.getTime() <= Date.now() } : null;

    if (!auth.permissions.has('documents.view')) return { cards: null, certificate };

    const today = riyadhToday();
    const monthStart = `${today.slice(0, 8)}01`;
    const [review, rejected, unreported, month] = await Promise.all([
      db.document.count({ where: { kind: 'INVOICE', status: 'DRAFT' } }),
      db.document.count({ where: { kind: 'INVOICE', status: 'REJECTED' } }),
      db.document.count({ where: { kind: 'INVOICE', profile: 'SIMPLIFIED', status: 'ISSUED' } }),
      db.document.aggregate({
        where: { kind: 'INVOICE', AND: [VALID], issueDate: { gte: toDate(monthStart), lte: toDate(today) } },
        _count: { _all: true },
        _sum: { taxExclusive: true, taxInclusive: true },
      }),
    ]);
    return {
      cards: {
        review,
        rejected,
        unreported,
        month: {
          from: monthStart,
          to: today,
          count: month._count._all,
          taxExclusive: dec((month._sum.taxExclusive ?? 0).toString()).toFixed(2),
          taxInclusive: dec((month._sum.taxInclusive ?? 0).toString()).toFixed(2),
        },
      },
      certificate,
    };
  }
}
