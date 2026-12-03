import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import type { Prisma } from '@zatca/db';
import { customerListSchema, customerSchema, type CustomerInput, type Paged } from '@zatca/shared';
import type { TenantAuth } from '../auth/auth.types.js';
import { RequirePermissions, Tenant } from '../auth/decorators.js';
import { AuditService } from '../common/audit.service.js';
import { DatabaseService } from '../common/database.service.js';
import { notFound } from '../common/errors.js';
import { parse, parseId } from '../common/validate.js';
import { customerBalances } from '../receipts/balances.js';
import { paging } from './paging.js';

const OPTIONAL = ['vatNumber', 'crNumber', 'otherId', 'phone', 'email', 'website', 'notes', 'cityEn', 'region', 'regionEn', 'district', 'street', 'streetEn', 'buildingNumber', 'postalCode'] as const;

/** Empty optional fields are stored as NULL, so clearing a field on edit really clears it. */
const toData = (input: CustomerInput) => {
  const data: Record<string, unknown> = { ...input };
  for (const key of OPTIONAL) data[key] = input[key] ?? null;
  return data as Prisma.CustomerUncheckedUpdateInput & { type: string; nameAr: string; nameEn: string; city: string };
};

const LIST_FIELDS = { id: true, type: true, nameAr: true, nameEn: true, vatNumber: true, phone: true, city: true, cityEn: true, createdAt: true } as const;

/** Customers (docs/UI_PLAN.md §3.5). Never deleted here: invoices will reference them. */
@Controller('customers')
@RequirePermissions('masterdata.manage')
export class CustomersController {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  async list(@Query() query: unknown, @Tenant() auth: TenantAuth): Promise<Paged<unknown>> {
    const { q, type, page, pageSize } = parse(customerListSchema, query);
    const where: Prisma.CustomerWhereInput = {
      ...(type ? { type } : {}),
      ...(q
        ? { OR: [{ nameAr: { contains: q } }, { nameEn: { contains: q } }, { vatNumber: { contains: q } }, { phone: { contains: q } }, { crNumber: { contains: q } }] }
        : {}),
    };
    const db = this.db.tenant(auth.tenantId);
    const [items, total] = await Promise.all([
      db.customer.findMany({ where, select: LIST_FIELDS, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...paging(page, pageSize) }),
      db.customer.count({ where }),
    ]);
    // Balance due (docs/UI_PLAN.md §3.5): accepted invoices + debit notes − credit notes − receipts.
    // The balance comes from the invoices: like the statement, only for those who may see them.
    if (!auth.permissions.has('documents.view')) return { items: items.map((c) => ({ ...c, balance: null })), total, page, pageSize };
    const balances = await customerBalances(db, items.map((c) => c.id));
    return { items: items.map((c) => ({ ...c, balance: balances.get(c.id) ?? '0.00' })), total, page, pageSize };
  }

  /** Every customer's id and names, for pickers (projects now, invoices in M5). */
  @Get('options')
  options(@Tenant() auth: TenantAuth) {
    return this.db.tenant(auth.tenantId).customer.findMany({ select: { id: true, nameAr: true, nameEn: true }, orderBy: { nameAr: 'asc' }, take: 5000 });
  }

  @Get(':id')
  async get(@Param('id') id: string, @Tenant() auth: TenantAuth) {
    const customer = await this.db.tenant(auth.tenantId).customer.findFirst({
      where: { id: parseId(id) },
      include: { projects: { select: { id: true, name: true, _count: { select: { purchaseOrders: true } } }, orderBy: { name: 'asc' } } },
    });
    if (!customer) throw notFound();
    return customer;
  }

  @Post()
  async create(@Body() body: unknown, @Tenant() auth: TenantAuth) {
    const data = toData(parse(customerSchema, body));
    const customer = await this.db.tenant(auth.tenantId).customer.create({ data: { ...data, tenantId: auth.tenantId } as Prisma.CustomerUncheckedCreateInput });
    await this.audit.log({ tenantId: auth.tenantId, actorId: auth.userId, action: 'customer.created', entityType: 'Customer', entityId: customer.id, ip: auth.ip });
    return { id: customer.id };
  }

  @Put(':id')
  @HttpCode(204)
  async update(@Param('id') id: string, @Body() body: unknown, @Tenant() auth: TenantAuth) {
    const customerId = parseId(id);
    const data = toData(parse(customerSchema, body));
    const result = await this.db.tenant(auth.tenantId).customer.updateMany({ where: { id: customerId }, data: data as Prisma.CustomerUpdateManyMutationInput });
    if (result.count === 0) throw notFound();
    await this.audit.log({ tenantId: auth.tenantId, actorId: auth.userId, action: 'customer.updated', entityType: 'Customer', entityId: customerId, ip: auth.ip });
  }
}
