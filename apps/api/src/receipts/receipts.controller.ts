import { Body, Controller, Get, Param, Post, Query, Res } from '@nestjs/common';
import { receiptListSchema, receiptSchema } from '@zatca/shared';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import type { TenantAuth } from '../auth/auth.types.js';
import { RequirePermissions, Tenant } from '../auth/decorators.js';
import { DatabaseService } from '../common/database.service.js';
import { parse, parseId } from '../common/validate.js';
import { notFound } from '../common/errors.js';
import { customerStatement } from './balances.js';
import { ReceiptsService } from './receipts.service.js';

/** Receipt vouchers (docs/UI_PLAN.md §3.4), all under receipts.manage. */
@Controller('receipts')
export class ReceiptsController {
  constructor(
    private readonly db: DatabaseService,
    private readonly receipts: ReceiptsService,
  ) {}

  @Get()
  @RequirePermissions('receipts.manage')
  list(@Query() query: unknown, @Tenant() auth: TenantAuth) {
    return this.receipts.list(auth, parse(receiptListSchema, query));
  }

  @Post()
  @RequirePermissions('receipts.manage')
  create(@Body() body: unknown, @Tenant() auth: TenantAuth) {
    return this.receipts.create(auth, parse(receiptSchema, body));
  }

  /** The form's customer list (a collector may not have the invoices pages). */
  @Get('options/customers')
  @RequirePermissions('receipts.manage')
  customers(@Tenant() auth: TenantAuth) {
    return this.db.tenant(auth.tenantId).customer.findMany({ select: { id: true, nameAr: true, nameEn: true, vatNumber: true }, orderBy: { nameAr: 'asc' }, take: 5000 });
  }

  /** The account a bank transfer goes to (shown in the form; the server takes it again on save). */
  @Get('options/bank')
  @RequirePermissions('receipts.manage')
  async bank(@Tenant() auth: TenantAuth) {
    return { bank: await this.db.tenant(auth.tenantId).bankAccount.findFirst({ select: { bankName: true, iban: true } }) };
  }

  /** The customer's invoices that still have something due ("الفاتورة المستحقة"), with their balance. */
  @Get('options/invoices')
  @RequirePermissions('receipts.manage')
  async invoices(@Query() query: unknown, @Tenant() auth: TenantAuth) {
    const { customerId } = parse(z.object({ customerId: z.string().trim().max(40).optional() }), query);
    return customerId ? this.receipts.dueInvoices(auth, customerId) : [];
  }

  @Get(':id')
  @RequirePermissions('receipts.manage')
  get(@Param('id') id: string, @Tenant() auth: TenantAuth) {
    return this.receipts.get(auth, parseId(id));
  }

  /** The printed voucher: opened to print, or downloaded with `?download=1`. */
  @Get(':id/pdf')
  @RequirePermissions('receipts.manage')
  async pdf(@Param('id') id: string, @Query() query: unknown, @Tenant() auth: TenantAuth, @Res({ passthrough: true }) reply: FastifyReply) {
    const { download } = parse(z.object({ download: z.enum(['1']).optional() }), query);
    const { number, pdf } = await this.receipts.pdf(auth, parseId(id));
    const name = `${number.replace(/[^A-Za-z0-9-]/g, '')}.pdf`;
    void reply
      .header('content-type', 'application/pdf')
      .header('content-disposition', `${download ? 'attachment' : 'inline'}; filename="${name}"`)
      .header('cache-control', 'private, no-store');
    return pdf;
  }
}

/**
 * A customer's statement of account (docs/UI_PLAN.md §3.5, the customer page's tab). Money owed and
 * paid, so documents.view on top of the customer pages' own permission.
 */
@Controller('customers')
export class CustomerStatementController {
  constructor(private readonly db: DatabaseService) {}

  @Get(':id/statement')
  @RequirePermissions('masterdata.manage', 'documents.view')
  async statement(@Param('id') id: string, @Query() query: unknown, @Tenant() auth: TenantAuth) {
    const { from, to } = parse(z.object({ from: z.iso.date().optional().catch(undefined), to: z.iso.date().optional().catch(undefined) }), query);
    const db = this.db.tenant(auth.tenantId);
    const customer = await db.customer.findFirst({ where: { id: parseId(id) }, select: { id: true } });
    if (!customer) throw notFound();
    return customerStatement(db, customer.id, from, to);
  }
}
