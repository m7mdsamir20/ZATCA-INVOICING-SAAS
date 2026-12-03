import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Put, Query, Res } from '@nestjs/common';
import { documentListSchema, documentPreviewSchema, invoiceSchema, noteSchema } from '@zatca/shared';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import type { TenantAuth } from '../auth/auth.types.js';
import { RequirePermissions, Tenant } from '../auth/decorators.js';
import { DatabaseService } from '../common/database.service.js';
import { notFound } from '../common/errors.js';
import { parse, parseId } from '../common/validate.js';
import { CONFIG, type AppConfig } from '../config.js';
import { ACCEPTED, DocumentsService } from './documents.service.js';
import { IssueService } from './issue.service.js';
import { PrintService } from './print/print.service.js';

const idQuery = (key: string) => z.object({ [key]: z.string().trim().max(40).optional() });

/** Sales invoices (docs/UI_PLAN.md §3.2). */
@Controller('invoices')
export class InvoicesController {
  constructor(private readonly documents: DocumentsService) {}

  @Get()
  @RequirePermissions('documents.view')
  list(@Query() query: unknown, @Tenant() auth: TenantAuth) {
    return this.documents.list(auth, parse(documentListSchema, query), ['INVOICE']);
  }

  @Post()
  @RequirePermissions('documents.manage')
  create(@Body() body: unknown, @Tenant() auth: TenantAuth) {
    return this.documents.createInvoice(auth, parse(invoiceSchema, body));
  }

  @Put(':id')
  @HttpCode(204)
  @RequirePermissions('documents.manage')
  async update(@Param('id') id: string, @Body() body: unknown, @Tenant() auth: TenantAuth) {
    await this.documents.updateInvoice(auth, parseId(id), parse(invoiceSchema, body));
  }
}

/** Credit and debit notes (docs/UI_PLAN.md §3.3). */
@Controller('notes')
export class NotesController {
  constructor(private readonly documents: DocumentsService) {}

  @Get()
  @RequirePermissions('documents.view')
  list(@Query() query: unknown, @Tenant() auth: TenantAuth) {
    return this.documents.list(auth, parse(documentListSchema, query), ['CREDIT', 'DEBIT']);
  }

  @Post()
  @RequirePermissions('documents.manage')
  create(@Body() body: unknown, @Tenant() auth: TenantAuth) {
    return this.documents.createNote(auth, parse(noteSchema, body));
  }

  @Put(':id')
  @HttpCode(204)
  @RequirePermissions('documents.manage')
  async update(@Param('id') id: string, @Body() body: unknown, @Tenant() auth: TenantAuth) {
    await this.documents.updateNote(auth, parseId(id), parse(noteSchema, body));
  }
}

/** What invoices and notes share: reading one, deleting a draft, approving, files, form pickers. */
@Controller('documents')
export class DocumentsController {
  constructor(
    @Inject(CONFIG) private readonly config: AppConfig,
    private readonly db: DatabaseService,
    private readonly documents: DocumentsService,
    private readonly issue: IssueService,
    private readonly print: PrintService,
  ) {}

  /** Live totals for the form: the browser never computes money itself (CLAUDE.md §4). */
  @Post('preview')
  @HttpCode(200)
  @RequirePermissions('documents.manage')
  preview(@Body() body: unknown, @Tenant() auth: TenantAuth) {
    return this.documents.preview(auth, parse(documentPreviewSchema, body));
  }

  /** Whether the company can issue: invoice code set, linked with ZATCA, and for which invoice types. */
  @Get('options/issuer')
  @RequirePermissions('documents.view')
  async issuer(@Tenant() auth: TenantAuth) {
    const db = this.db.tenant(auth.tenantId);
    const [company, unit] = await Promise.all([
      db.tenant.findUniqueOrThrow({ where: { id: auth.tenantId }, select: { invoicePrefix: true } }),
      db.egsUnit.findFirst({ where: { env: this.config.ZATCA_ENV }, select: { step: true, invoiceType: true } }),
    ]);
    const linked = unit?.step === 'ACTIVE';
    return { invoicePrefix: company.invoicePrefix, linked, invoiceType: linked ? unit.invoiceType : null };
  }

  /** Also for the list filter, so documents.view is enough (the list shows customer names anyway). */
  @Get('options/customers')
  @RequirePermissions('documents.view')
  customers(@Tenant() auth: TenantAuth) {
    return this.db.tenant(auth.tenantId).customer.findMany({ select: { id: true, type: true, nameAr: true, nameEn: true, vatNumber: true }, orderBy: { nameAr: 'asc' }, take: 5000 });
  }

  @Get('options/projects')
  @RequirePermissions('documents.manage')
  async projects(@Query() query: unknown, @Tenant() auth: TenantAuth) {
    const { customerId } = parse(idQuery('customerId'), query);
    if (!customerId) return [];
    return this.db.tenant(auth.tenantId).project.findMany({ where: { customerId }, select: { id: true, name: true }, orderBy: { name: 'asc' }, take: 5000 });
  }

  @Get('options/purchase-orders')
  @RequirePermissions('documents.manage')
  async purchaseOrders(@Query() query: unknown, @Tenant() auth: TenantAuth) {
    const { projectId } = parse(idQuery('projectId'), query);
    if (!projectId) return [];
    return this.db.tenant(auth.tenantId).purchaseOrder.findMany({ where: { projectId }, select: { id: true, number: true }, orderBy: { number: 'asc' }, take: 5000 });
  }

  /** Accepted invoices a note can be made on, searched by number or customer. */
  @Get('options/invoices')
  @RequirePermissions('documents.manage')
  invoices(@Query() query: unknown, @Tenant() auth: TenantAuth) {
    const { q } = parse(z.object({ q: z.string().trim().max(100).optional() }), query);
    return this.db.tenant(auth.tenantId).document.findMany({
      where: {
        kind: 'INVOICE',
        status: { in: ACCEPTED },
        ...(q ? { OR: [{ number: { contains: q } }, { customer: { nameAr: { contains: q } } }, { customer: { nameEn: { contains: q } } }] } : {}),
      },
      select: { id: true, number: true, taxInclusive: true, issueDate: true, customer: { select: { nameAr: true, nameEn: true } } },
      orderBy: { issuedAt: 'desc' },
      take: 50,
    });
  }

  @Get(':id')
  @RequirePermissions('documents.view')
  get(@Param('id') id: string, @Tenant() auth: TenantAuth) {
    return this.documents.get(auth, parseId(id));
  }

  /** Drafts only; documents.delete for any draft, documents.deleteOwn for one's own. */
  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('documents.view')
  async remove(@Param('id') id: string, @Tenant() auth: TenantAuth) {
    await this.documents.remove(auth, parseId(id));
  }

  /** Approving = issuing and sending to ZATCA; there is no separate "send" (CLAUDE.md rule 5). */
  @Post(':id/approve')
  @HttpCode(200)
  @RequirePermissions('documents.approve')
  approve(@Param('id') id: string, @Tenant() auth: TenantAuth) {
    return this.issue.approve(auth, parseId(id));
  }

  /** The XML to hand to the customer: ZATCA's stamped copy once cleared, otherwise ours. */
  @Get(':id/xml')
  @RequirePermissions('documents.view')
  async xml(@Param('id') id: string, @Tenant() auth: TenantAuth, @Res({ passthrough: true }) reply: FastifyReply) {
    const doc = await this.db.tenant(auth.tenantId).document.findFirst({
      where: { id: parseId(id), status: { not: 'DRAFT' } },
      select: { number: true, signedXml: true, clearedXml: true },
    });
    if (!doc?.signedXml) throw notFound();
    const name = `${(doc.number ?? 'document').replace(/[^A-Za-z0-9-]/g, '')}.xml`;
    void reply.header('content-type', 'application/xml; charset=utf-8').header('content-disposition', `attachment; filename="${name}"`);
    return doc.clearedXml ?? doc.signedXml;
  }

  /**
   * The printed copy as a PDF (docs/UI_PLAN.md "شكل الطباعة"): opened in the browser to print, or
   * downloaded with `?download=1`. Only what the customer may receive: see PrintService.
   */
  @Get(':id/pdf')
  @RequirePermissions('documents.view')
  async pdf(@Param('id') id: string, @Query() query: unknown, @Tenant() auth: TenantAuth, @Res({ passthrough: true }) reply: FastifyReply) {
    const { download } = parse(z.object({ download: z.enum(['1']).optional() }), query);
    const { number, pdf } = await this.print.pdf(auth, parseId(id));
    const name = `${number.replace(/[^A-Za-z0-9-]/g, '')}.pdf`;
    void reply
      .header('content-type', 'application/pdf')
      .header('content-disposition', `${download ? 'attachment' : 'inline'}; filename="${name}"`)
      .header('cache-control', 'private, no-store');
    return pdf;
  }
}
