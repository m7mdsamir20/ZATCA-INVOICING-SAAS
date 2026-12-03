import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import type { Prisma } from '@zatca/db';
import { projectListSchema, projectSchema, type Paged } from '@zatca/shared';
import { z } from 'zod';
import type { TenantAuth } from '../auth/auth.types.js';
import { RequirePermissions, Tenant } from '../auth/decorators.js';
import { AuditService } from '../common/audit.service.js';
import { DatabaseService } from '../common/database.service.js';
import { notFound } from '../common/errors.js';
import { parse, parseId } from '../common/validate.js';
import { missingRef, paging, uniqueOr } from './paging.js';

const customerRef = { select: { id: true, nameAr: true, nameEn: true } } as const;

/** Projects of customers (docs/UI_PLAN.md §3.6). */
@Controller('projects')
@RequirePermissions('masterdata.manage')
export class ProjectsController {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  async list(@Query() query: unknown, @Tenant() auth: TenantAuth): Promise<Paged<unknown>> {
    const { q, customerId, page, pageSize } = parse(projectListSchema, query);
    const where: Prisma.ProjectWhereInput = {
      ...(customerId ? { customerId } : {}),
      ...(q ? { OR: [{ name: { contains: q } }, { customer: { nameAr: { contains: q } } }, { customer: { nameEn: { contains: q } } }] } : {}),
    };
    const db = this.db.tenant(auth.tenantId);
    const [items, total] = await Promise.all([
      db.project.findMany({
        where,
        select: { id: true, name: true, createdAt: true, customer: customerRef, _count: { select: { purchaseOrders: true } } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        ...paging(page, pageSize),
      }),
      db.project.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  /** Projects for pickers, optionally of one customer (purchase orders now, invoices in M5). */
  @Get('options')
  options(@Query() query: unknown, @Tenant() auth: TenantAuth) {
    const { customerId } = parse(z.object({ customerId: z.string().max(40).optional() }), query);
    return this.db.tenant(auth.tenantId).project.findMany({
      where: customerId ? { customerId } : {},
      select: { id: true, name: true, customer: customerRef },
      orderBy: { name: 'asc' },
      take: 5000,
    });
  }

  @Post()
  async create(@Body() body: unknown, @Tenant() auth: TenantAuth) {
    const input = parse(projectSchema, body);
    const db = this.db.tenant(auth.tenantId);
    await this.assertCustomer(auth.tenantId, input.customerId);
    const project = await uniqueOr('project.taken', () => db.project.create({ data: { tenantId: auth.tenantId, ...input } }));
    await this.audit.log({ tenantId: auth.tenantId, actorId: auth.userId, action: 'project.created', entityType: 'Project', entityId: project.id, ip: auth.ip });
    return { id: project.id };
  }

  @Put(':id')
  @HttpCode(204)
  async update(@Param('id') id: string, @Body() body: unknown, @Tenant() auth: TenantAuth) {
    const projectId = parseId(id);
    const input = parse(projectSchema, body);
    const db = this.db.tenant(auth.tenantId);
    if (!(await db.project.findFirst({ where: { id: projectId }, select: { id: true } }))) throw notFound();
    await this.assertCustomer(auth.tenantId, input.customerId);
    await uniqueOr('project.taken', () => db.project.updateMany({ where: { id: projectId }, data: input }));
    await this.audit.log({ tenantId: auth.tenantId, actorId: auth.userId, action: 'project.updated', entityType: 'Project', entityId: projectId, ip: auth.ip });
  }

  /** The customer must belong to this company — another company's id is "not found", never linked. */
  private async assertCustomer(tenantId: string, customerId: string) {
    const found = await this.db.tenant(tenantId).customer.findFirst({ where: { id: customerId }, select: { id: true } });
    if (!found) throw missingRef('customerId', 'customer.notFound');
  }
}
