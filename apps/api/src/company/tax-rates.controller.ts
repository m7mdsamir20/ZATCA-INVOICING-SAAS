import { Body, Controller, Delete, Get, HttpCode, Param, Post } from '@nestjs/common';
import { taxRateSchema } from '@zatca/shared';
import type { TenantAuth } from '../auth/auth.types.js';
import { RequirePermissions, Tenant } from '../auth/decorators.js';
import { AuditService } from '../common/audit.service.js';
import { DatabaseService } from '../common/database.service.js';
import { badRequest, conflict, notFound } from '../common/errors.js';
import { parse, parseId } from '../common/validate.js';

const toDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
const isoOf = (date: Date) => date.toISOString().slice(0, 10);

/** Today's date in Saudi Arabia (YYYY-MM-DD): what "in effect" means for a company there. */
export function riyadhToday(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh' }).format(now);
}

export type TaxRateState = 'current' | 'scheduled' | 'past';

/**
 * VAT rates by "effective from" date. A rate is never edited: a change is a new rate with its
 * own date, so invoices keep the rate of their supply date. Only a rate that has not taken effect
 * yet can be deleted, because nothing can have been issued with it.
 */
@Controller('company/tax-rates')
@RequirePermissions('settings.manage')
export class TaxRatesController {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  async list(@Tenant() auth: TenantAuth) {
    const rates = await this.db.tenant(auth.tenantId).taxRate.findMany({
      orderBy: { effectiveFrom: 'desc' },
      select: { id: true, ratePercent: true, effectiveFrom: true, createdAt: true },
    });
    const today = riyadhToday();
    const currentId = rates.find((r) => isoOf(r.effectiveFrom) <= today)?.id;
    return rates.map((r) => {
      const effectiveFrom = isoOf(r.effectiveFrom);
      const state: TaxRateState = r.id === currentId ? 'current' : effectiveFrom > today ? 'scheduled' : 'past';
      return { id: r.id, ratePercent: r.ratePercent.toFixed(2), effectiveFrom, createdAt: r.createdAt, state };
    });
  }

  @Post()
  async create(@Body() body: unknown, @Tenant() auth: TenantAuth) {
    const input = parse(taxRateSchema, body);
    const db = this.db.tenant(auth.tenantId);
    const effectiveFrom = toDate(input.effectiveFrom);
    if (await db.taxRate.findFirst({ where: { effectiveFrom }, select: { id: true } })) {
      throw badRequest('validation', { effectiveFrom: 'taxRate.dateTaken' });
    }
    const rate = await db.taxRate.create({
      data: { tenantId: auth.tenantId, ratePercent: input.ratePercent, effectiveFrom, createdById: auth.userId },
    });
    await this.log(auth, 'tax_rate.created', rate.id, { ratePercent: input.ratePercent, effectiveFrom: input.effectiveFrom });
    return { id: rate.id };
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id') id: string, @Tenant() auth: TenantAuth) {
    const db = this.db.tenant(auth.tenantId);
    const rate = await db.taxRate.findFirst({ where: { id: parseId(id) } });
    if (!rate) throw notFound();
    if (isoOf(rate.effectiveFrom) <= riyadhToday()) throw conflict('taxRate.alreadyEffective');
    await db.taxRate.deleteMany({ where: { id: rate.id } });
    await this.log(auth, 'tax_rate.deleted', rate.id, {
      ratePercent: rate.ratePercent.toFixed(2),
      effectiveFrom: isoOf(rate.effectiveFrom),
    });
  }

  private log(auth: TenantAuth, action: string, entityId: string, meta: Record<string, string>) {
    return this.audit.log({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action,
      entityType: 'TaxRate',
      entityId,
      meta,
      ip: auth.ip,
    });
  }
}
