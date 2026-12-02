import { Body, Controller, Get, HttpCode, Put } from '@nestjs/common';
import { companyProfileSchema } from '@zatca/shared';
import type { TenantAuth } from '../auth/auth.types.js';
import { RequirePermissions, Tenant } from '../auth/decorators.js';
import { AuditService } from '../common/audit.service.js';
import { DatabaseService } from '../common/database.service.js';
import { parse } from '../common/validate.js';

const toDate = (iso: string | undefined) => (iso ? new Date(`${iso}T00:00:00Z`) : null);

@Controller('company/profile')
export class ProfileController {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  /** Any company user may read the profile (needed for printing and headers). */
  @Get()
  async get(@Tenant() auth: TenantAuth) {
    const { logo, ...profile } = await this.db.tenant(auth.tenantId).tenant.findUniqueOrThrow({
      where: { id: auth.tenantId },
      select: {
        nameAr: true,
        nameEn: true,
        vatNumber: true,
        crNumber: true,
        otherId: true,
        phone: true,
        email: true,
        website: true,
        city: true,
        cityEn: true,
        region: true,
        regionEn: true,
        district: true,
        street: true,
        streetEn: true,
        buildingNumber: true,
        postalCode: true,
        phase1StartDate: true,
        phase2StartDate: true,
        status: true,
        subscriptionStart: true,
        subscriptionEnd: true,
        logo: { select: { updatedAt: true } },
      },
    });
    // When the logo last changed (null = none): the page uses it to show and refresh the image.
    return { ...profile, logoUpdatedAt: logo?.updatedAt ?? null };
  }

  /** The VAT number is set by the platform and is not editable here (it is bound to ZATCA certificates). */
  @Put()
  @HttpCode(204)
  @RequirePermissions('settings.manage')
  async update(@Body() body: unknown, @Tenant() auth: TenantAuth) {
    const input = parse(companyProfileSchema, body);
    await this.db.tenant(auth.tenantId).tenant.update({
      where: { id: auth.tenantId },
      data: {
        ...input,
        otherId: input.otherId ?? null,
        phone: input.phone ?? null,
        email: input.email ?? null,
        website: input.website ?? null,
        cityEn: input.cityEn ?? null,
        region: input.region ?? null,
        regionEn: input.regionEn ?? null,
        district: input.district ?? null,
        street: input.street ?? null,
        streetEn: input.streetEn ?? null,
        buildingNumber: input.buildingNumber ?? null,
        postalCode: input.postalCode ?? null,
        phase1StartDate: toDate(input.phase1StartDate),
        phase2StartDate: toDate(input.phase2StartDate),
      },
    });
    await this.audit.log({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action: 'company.profile_updated',
      entityType: 'Tenant',
      entityId: auth.tenantId,
      ip: auth.ip,
    });
  }
}
