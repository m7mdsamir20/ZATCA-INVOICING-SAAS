import { Body, Controller, Delete, Get, HttpCode, Put, Res } from '@nestjs/common';
import { LOGO_MAX_BYTES } from '@zatca/shared';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import type { TenantAuth } from '../auth/auth.types.js';
import { RequirePermissions, Tenant } from '../auth/decorators.js';
import { AuditService } from '../common/audit.service.js';
import { DatabaseService } from '../common/database.service.js';
import { badRequest, notFound } from '../common/errors.js';
import { parse } from '../common/validate.js';

/** Sent as JSON (a data: URL), like every other write, so the CSRF rule "JSON bodies only" holds. */
const uploadSchema = z.object({ dataUrl: z.string().max(Math.ceil((LOGO_MAX_BYTES * 4) / 3) + 64) });

/**
 * The company logo, printed on invoices. Any company user may read it (printing needs it);
 * only `settings.manage` may change it. PNG and JPEG only — never SVG (it can carry scripts).
 */
@Controller('company/logo')
export class LogoController {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  async get(@Tenant() auth: TenantAuth, @Res({ passthrough: true }) reply: FastifyReply): Promise<Buffer> {
    const logo = await this.db.tenant(auth.tenantId).companyLogo.findFirst({ select: { mimeType: true, data: true } });
    if (!logo) throw notFound();
    void reply
      .header('content-type', logo.mimeType)
      .header('content-disposition', 'inline; filename="logo"')
      // Private: behind the session. The page adds ?v=<updatedAt>, so a new logo shows at once.
      .header('cache-control', 'private, max-age=86400');
    return Buffer.from(logo.data);
  }

  @Put()
  @RequirePermissions('settings.manage')
  async save(@Body() body: unknown, @Tenant() auth: TenantAuth): Promise<{ updatedAt: Date }> {
    const { data, mimeType } = decodeLogo(parse(uploadSchema, body).dataUrl);
    const logo = await this.db.tenant(auth.tenantId).companyLogo.upsert({
      where: { tenantId: auth.tenantId },
      create: { tenantId: auth.tenantId, mimeType, data },
      update: { mimeType, data },
      select: { id: true, updatedAt: true },
    });
    await this.audit.log({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action: 'company.logo_saved',
      entityType: 'CompanyLogo',
      entityId: logo.id,
      meta: { mimeType, bytes: data.length },
      ip: auth.ip,
    });
    return { updatedAt: logo.updatedAt };
  }

  @Delete()
  @HttpCode(204)
  @RequirePermissions('settings.manage')
  async remove(@Tenant() auth: TenantAuth): Promise<void> {
    const { count } = await this.db.tenant(auth.tenantId).companyLogo.deleteMany({});
    if (count > 0) {
      await this.audit.log({ tenantId: auth.tenantId, actorId: auth.userId, action: 'company.logo_removed', ip: auth.ip });
    }
  }
}

/**
 * Accepts `data:image/png;base64,...` or `data:image/jpeg;base64,...`. The type is decided from the
 * file's first bytes (its "magic number"), not from the label, so a renamed file is refused.
 */
export function decodeLogo(dataUrl: string): { data: Uint8Array<ArrayBuffer>; mimeType: 'image/png' | 'image/jpeg' } {
  const match = /^data:image\/(?:png|jpe?g);base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!match) throw badRequest('validation', { logo: 'logo.type' });
  const bytes = Buffer.from(match[1]!, 'base64');
  if (bytes.length === 0) throw badRequest('validation', { logo: 'logo.type' });
  if (bytes.length > LOGO_MAX_BYTES) throw badRequest('validation', { logo: 'logo.tooLarge' });

  const isPng = bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (!isPng && !isJpeg) throw badRequest('validation', { logo: 'logo.type' });
  return { data: new Uint8Array(bytes), mimeType: isPng ? 'image/png' : 'image/jpeg' };
}
