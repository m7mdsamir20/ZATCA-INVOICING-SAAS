import { Body, Controller, Get, HttpCode, Param, Post, Query, Res } from '@nestjs/common';
import { ticketListSchema, ticketMessageSchema, ticketStatusSchema } from '@zatca/shared';
import type { FastifyReply } from 'fastify';
import type { AuthContext, TenantAuth } from '../auth/auth.types.js';
import { Auth, PlatformOnly, Tenant } from '../auth/decorators.js';
import { parse, parseId } from '../common/validate.js';
import { SupportService } from './support.service.js';

/** Always a download, with the type decided at upload; never rendered in the app's origin. */
function sendFile(reply: FastifyReply, file: { name: string; type: string; data: Buffer }) {
  const ascii = file.name.replace(/[^A-Za-z0-9._-]/g, '_');
  void reply
    .header('content-type', file.type)
    .header('content-disposition', `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.name)}`)
    .header('x-content-type-options', 'nosniff')
    .header('cache-control', 'private, no-store');
  return file.data;
}

/** The company's support tickets (docs/UI_PLAN.md §3.10): every company user, no extra permission. */
@Controller('support/tickets')
export class SupportController {
  constructor(private readonly support: SupportService) {}

  @Get()
  list(@Query() query: unknown, @Tenant() auth: TenantAuth) {
    return this.support.list({ tenantId: auth.tenantId }, parse(ticketListSchema, query));
  }

  @Post()
  create(@Body() body: unknown, @Tenant() auth: TenantAuth) {
    return this.support.create(auth, parse(ticketMessageSchema, body));
  }

  @Get(':id')
  get(@Param('id') id: string, @Tenant() auth: TenantAuth) {
    return this.support.get({ tenantId: auth.tenantId }, parseId(id));
  }

  @Post(':id/messages')
  @HttpCode(204)
  async reply(@Param('id') id: string, @Body() body: unknown, @Tenant() auth: TenantAuth) {
    await this.support.reply({ tenantId: auth.tenantId }, auth, parseId(id), parse(ticketMessageSchema, body));
  }

  @Post(':id/status')
  @HttpCode(204)
  async status(@Param('id') id: string, @Body() body: unknown, @Tenant() auth: TenantAuth) {
    await this.support.setStatus({ tenantId: auth.tenantId }, auth, parseId(id), parse(ticketStatusSchema, body).status);
  }

  @Get(':id/messages/:messageId/attachment')
  async attachment(@Param('id') id: string, @Param('messageId') messageId: string, @Tenant() auth: TenantAuth, @Res({ passthrough: true }) reply: FastifyReply) {
    return sendFile(reply, await this.support.attachment({ tenantId: auth.tenantId }, parseId(id), parseId(messageId)));
  }
}

/** The platform's support desk: every company's tickets, and replying to them. */
@PlatformOnly()
@Controller('platform/tickets')
export class PlatformTicketsController {
  constructor(private readonly support: SupportService) {}

  @Get()
  list(@Query() query: unknown) {
    return this.support.list({ platform: true }, parse(ticketListSchema, query));
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.support.get({ platform: true }, parseId(id));
  }

  @Post(':id/messages')
  @HttpCode(204)
  async reply(@Param('id') id: string, @Body() body: unknown, @Auth() auth: AuthContext) {
    await this.support.reply({ platform: true }, auth, parseId(id), parse(ticketMessageSchema, body));
  }

  @Post(':id/status')
  @HttpCode(204)
  async status(@Param('id') id: string, @Body() body: unknown, @Auth() auth: AuthContext) {
    await this.support.setStatus({ platform: true }, auth, parseId(id), parse(ticketStatusSchema, body).status);
  }

  @Get(':id/messages/:messageId/attachment')
  async attachment(@Param('id') id: string, @Param('messageId') messageId: string, @Res({ passthrough: true }) reply: FastifyReply) {
    return sendFile(reply, await this.support.attachment({ platform: true }, parseId(id), parseId(messageId)));
  }
}
