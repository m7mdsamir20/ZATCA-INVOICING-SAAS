import { Body, Controller, Get, HttpCode, Put } from '@nestjs/common';
import { bankAccountSchema } from '@zatca/shared';
import type { TenantAuth } from '../auth/auth.types.js';
import { RequirePermissions, Tenant } from '../auth/decorators.js';
import { AuditService } from '../common/audit.service.js';
import { DatabaseService } from '../common/database.service.js';
import { parse } from '../common/validate.js';

const SELECT = { bankName: true, accountName: true, iban: true, accountNumber: true, updatedAt: true } as const;

/**
 * The company's single bank account, printed on invoices and receipts. There is exactly one per
 * company (unique tenantId): it is filled in the first time and edited in place after that.
 */
@Controller('company/bank-account')
@RequirePermissions('settings.manage')
export class BankAccountController {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  /** The account, or `null` while the company hasn't entered it yet. */
  @Get()
  async get(@Tenant() auth: TenantAuth) {
    return (await this.db.tenant(auth.tenantId).bankAccount.findFirst({ select: SELECT })) ?? null;
  }

  @Put()
  @HttpCode(204)
  async save(@Body() body: unknown, @Tenant() auth: TenantAuth) {
    const input = parse(bankAccountSchema, body);
    const data = { ...input, accountNumber: input.accountNumber ?? null };
    // The scoped client adds tenantId to `where` and forces it into `create`.
    const account = await this.db.tenant(auth.tenantId).bankAccount.upsert({
      where: { tenantId: auth.tenantId },
      create: { tenantId: auth.tenantId, ...data },
      update: data,
      select: { id: true },
    });
    await this.audit.log({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action: 'bank_account.saved',
      entityType: 'BankAccount',
      entityId: account.id,
      ip: auth.ip,
    });
  }
}
