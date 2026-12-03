import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common';
import { branchSchema, type BranchInput } from '@zatca/shared';
import type { TenantAuth } from '../auth/auth.types.js';
import { RequirePermissions, Tenant } from '../auth/decorators.js';
import { AuditService } from '../common/audit.service.js';
import { DatabaseService } from '../common/database.service.js';
import { notFound } from '../common/errors.js';
import { parse, parseId } from '../common/validate.js';
import { CONFIG, type AppConfig } from '../config.js';
import { uniqueOr } from '../masterdata/paging.js';

const nullable = (input: BranchInput) => ({
  ...input,
  crNumber: input.crNumber ?? null,
  cityEn: input.cityEn ?? null,
  region: input.region ?? null,
  regionEn: input.regionEn ?? null,
  district: input.district ?? null,
  street: input.street ?? null,
  streetEn: input.streetEn ?? null,
  buildingNumber: input.buildingNumber ?? null,
  postalCode: input.postalCode ?? null,
});

/** Branches are deactivated, never deleted (documents will reference them). */
@Controller('company/branches')
@RequirePermissions('settings.manage')
export class BranchesController {
  constructor(
    @Inject(CONFIG) private readonly config: AppConfig,
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  /** With each branch's ZATCA link on the current environment (step + certificate expiry only). */
  @Get()
  async list(@Tenant() auth: TenantAuth) {
    const branches = await this.db.tenant(auth.tenantId).branch.findMany({
      orderBy: { createdAt: 'asc' },
      include: { egsUnits: { where: { env: this.config.ZATCA_ENV }, select: { step: true, certExpiresAt: true } } },
    });
    return branches.map(({ egsUnits, ...branch }) => ({
      ...branch,
      zatca: egsUnits[0] ? { step: egsUnits[0].step, certExpiresAt: egsUnits[0].certExpiresAt } : null,
    }));
  }

  @Get(':id')
  async get(@Param('id') id: string, @Tenant() auth: TenantAuth) {
    const branch = await this.db.tenant(auth.tenantId).branch.findFirst({ where: { id: parseId(id) } });
    if (!branch) throw notFound();
    return branch;
  }

  @Post()
  async create(@Body() body: unknown, @Tenant() auth: TenantAuth) {
    const input = parse(branchSchema, body);
    const branch = await uniqueOr('invoicePrefix.taken', () =>
      this.db.tenant(auth.tenantId).branch.create({ data: { tenantId: auth.tenantId, ...nullable(input) } }),
    );
    await this.audit.log({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action: 'branch.created',
      entityType: 'Branch',
      entityId: branch.id,
      ip: auth.ip,
    });
    return { id: branch.id };
  }

  @Put(':id')
  @HttpCode(204)
  async update(@Param('id') id: string, @Body() body: unknown, @Tenant() auth: TenantAuth) {
    const branchId = parseId(id);
    const input = parse(branchSchema, body);
    // TODO(M5): refuse a different prefix once the branch has issued an invoice (docs/UI_PLAN.md §5).
    const result = await uniqueOr('invoicePrefix.taken', () =>
      this.db.tenant(auth.tenantId).branch.updateMany({ where: { id: branchId }, data: nullable(input) }),
    );
    if (result.count === 0) throw notFound();
    await this.audit.log({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action: 'branch.updated',
      entityType: 'Branch',
      entityId: branchId,
      ip: auth.ip,
    });
  }
}
