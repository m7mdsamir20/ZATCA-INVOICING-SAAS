import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import type { Prisma } from '@zatca/db';
import { purchaseOrderListSchema, purchaseOrderSchema, type Paged } from '@zatca/shared';
import type { TenantAuth } from '../auth/auth.types.js';
import { RequirePermissions, Tenant } from '../auth/decorators.js';
import { AuditService } from '../common/audit.service.js';
import { DatabaseService } from '../common/database.service.js';
import { notFound } from '../common/errors.js';
import { parse, parseId } from '../common/validate.js';
import { missingRef, paging, uniqueOr } from './paging.js';

/** Purchase orders within projects (docs/UI_PLAN.md §3.7). */
@Controller('purchase-orders')
@RequirePermissions('masterdata.manage')
export class PurchaseOrdersController {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  async list(@Query() query: unknown, @Tenant() auth: TenantAuth): Promise<Paged<unknown>> {
    const { q, projectId, customerId, page, pageSize } = parse(purchaseOrderListSchema, query);
    const where: Prisma.PurchaseOrderWhereInput = {
      ...(projectId ? { projectId } : {}),
      ...(customerId ? { project: { customerId } } : {}),
      ...(q
        ? {
            OR: [
              { number: { contains: q } },
              { project: { name: { contains: q } } },
              { project: { customer: { nameAr: { contains: q } } } },
              { project: { customer: { nameEn: { contains: q } } } },
            ],
          }
        : {}),
    };
    const db = this.db.tenant(auth.tenantId);
    const [items, total] = await Promise.all([
      db.purchaseOrder.findMany({
        where,
        select: { id: true, number: true, createdAt: true, project: { select: { id: true, name: true, customer: { select: { id: true, nameAr: true, nameEn: true } } } } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        ...paging(page, pageSize),
      }),
      db.purchaseOrder.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  @Post()
  async create(@Body() body: unknown, @Tenant() auth: TenantAuth) {
    const input = parse(purchaseOrderSchema, body);
    const db = this.db.tenant(auth.tenantId);
    await this.assertProject(auth.tenantId, input.projectId);
    const po = await uniqueOr('purchaseOrder.taken', () => db.purchaseOrder.create({ data: { tenantId: auth.tenantId, ...input } }));
    await this.audit.log({ tenantId: auth.tenantId, actorId: auth.userId, action: 'purchase_order.created', entityType: 'PurchaseOrder', entityId: po.id, ip: auth.ip });
    return { id: po.id };
  }

  @Put(':id')
  @HttpCode(204)
  async update(@Param('id') id: string, @Body() body: unknown, @Tenant() auth: TenantAuth) {
    const poId = parseId(id);
    const input = parse(purchaseOrderSchema, body);
    const db = this.db.tenant(auth.tenantId);
    if (!(await db.purchaseOrder.findFirst({ where: { id: poId }, select: { id: true } }))) throw notFound();
    await this.assertProject(auth.tenantId, input.projectId);
    await uniqueOr('purchaseOrder.taken', () => db.purchaseOrder.updateMany({ where: { id: poId }, data: input }));
    await this.audit.log({ tenantId: auth.tenantId, actorId: auth.userId, action: 'purchase_order.updated', entityType: 'PurchaseOrder', entityId: poId, ip: auth.ip });
  }

  private async assertProject(tenantId: string, projectId: string) {
    const found = await this.db.tenant(tenantId).project.findFirst({ where: { id: projectId }, select: { id: true } });
    if (!found) throw missingRef('projectId', 'project.notFound');
  }
}
