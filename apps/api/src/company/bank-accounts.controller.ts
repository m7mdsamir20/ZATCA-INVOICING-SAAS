import { Body, Controller, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { bankAccountSchema, type BankAccountInput } from '@zatca/shared';
import type { TenantAuth } from '../auth/auth.types.js';
import { RequirePermissions, Tenant } from '../auth/decorators.js';
import { AuditService } from '../common/audit.service.js';
import { DatabaseService } from '../common/database.service.js';
import { conflict, notFound } from '../common/errors.js';
import { parse, parseId } from '../common/validate.js';

const SELECT = {
  id: true,
  bankName: true,
  accountName: true,
  iban: true,
  accountNumber: true,
  isActive: true,
  createdAt: true,
} as const;

const toData = (input: BankAccountInput) => ({ ...input, accountNumber: input.accountNumber ?? null });

/**
 * The company's bank accounts (printed on invoices and receipts). Deactivated, never deleted,
 * because documents will reference them.
 */
@Controller('company/bank-accounts')
@RequirePermissions('settings.manage')
export class BankAccountsController {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  list(@Tenant() auth: TenantAuth) {
    return this.db.tenant(auth.tenantId).bankAccount.findMany({ orderBy: { createdAt: 'asc' }, select: SELECT });
  }

  @Post()
  async create(@Body() body: unknown, @Tenant() auth: TenantAuth) {
    const input = parse(bankAccountSchema, body);
    await this.ensureIbanFree(auth, input.iban);
    const account = await this.db.tenant(auth.tenantId).bankAccount.create({
      data: { tenantId: auth.tenantId, ...toData(input) },
    });
    await this.log(auth, 'bank_account.created', account.id);
    return { id: account.id };
  }

  @Put(':id')
  @HttpCode(204)
  async update(@Param('id') id: string, @Body() body: unknown, @Tenant() auth: TenantAuth) {
    const accountId = parseId(id);
    const input = parse(bankAccountSchema, body);
    const db = this.db.tenant(auth.tenantId);
    const existing = await db.bankAccount.findFirst({ where: { id: accountId }, select: { id: true } });
    if (!existing) throw notFound();
    await this.ensureIbanFree(auth, input.iban, accountId);
    await db.bankAccount.updateMany({ where: { id: accountId }, data: toData(input) });
    await this.log(auth, 'bank_account.updated', accountId);
  }

  /** An IBAN appears once per company. */
  private async ensureIbanFree(auth: TenantAuth, iban: string, exceptId?: string) {
    const taken = await this.db.tenant(auth.tenantId).bankAccount.findFirst({
      where: { iban, ...(exceptId ? { id: { not: exceptId } } : {}) },
      select: { id: true },
    });
    if (taken) throw conflict('iban.taken');
  }

  private log(auth: TenantAuth, action: string, entityId: string) {
    return this.audit.log({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action,
      entityType: 'BankAccount',
      entityId,
      ip: auth.ip,
    });
  }
}
