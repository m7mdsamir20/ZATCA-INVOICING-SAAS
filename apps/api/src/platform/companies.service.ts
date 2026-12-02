import { Injectable } from '@nestjs/common';
import { OWNER_ROLE_KEY, ROLE_PRESETS, type CreateCompanyInput, type UpdateSubscriptionInput } from '@zatca/shared';
import { hashPassword } from '../auth/password.js';
import { AuditService } from '../common/audit.service.js';
import { DatabaseService } from '../common/database.service.js';
import { conflict, notFound } from '../common/errors.js';
import { AuthService } from '../auth/auth.service.js';
import type { AuthContext } from '../auth/auth.types.js';

/** Saudi VAT has been 15% since 2020-07-01; each company starts with it and can add new rates. */
const DEFAULT_VAT = { ratePercent: '15.00', effectiveFrom: new Date('2020-07-01T00:00:00Z') };

const toDate = (iso: string) => new Date(`${iso}T00:00:00Z`);

/**
 * Platform administration. Deliberately exposes company metadata only — never invoices,
 * customers or any other business data of a company.
 */
@Injectable()
export class CompaniesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly auth: AuthService,
    private readonly audit: AuditService,
  ) {}

  async list() {
    const tenants = await this.db.platform.tenant.findMany({
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        nameAr: true,
        nameEn: true,
        vatNumber: true,
        status: true,
        subscriptionStart: true,
        subscriptionEnd: true,
        createdAt: true,
        _count: { select: { branches: true, users: true } },
      },
    });
    return tenants.map(({ _count, ...t }) => ({ ...t, branchCount: _count.branches, userCount: _count.users }));
  }

  async get(id: string) {
    const tenant = await this.db.platform.tenant.findUnique({
      where: { id },
      select: {
        id: true,
        nameAr: true,
        nameEn: true,
        vatNumber: true,
        crNumber: true,
        status: true,
        subscriptionStart: true,
        subscriptionEnd: true,
        createdAt: true,
        _count: { select: { branches: true, users: true } },
        users: {
          where: { role: { key: OWNER_ROLE_KEY } },
          select: { id: true, name: true, username: true, email: true, status: true, lastLoginAt: true },
        },
      },
    });
    if (!tenant) throw notFound();
    const { _count, users, ...rest } = tenant;
    return { ...rest, branchCount: _count.branches, userCount: _count.users, managers: users };
  }

  /** Creates the company, its preset roles, the default VAT rate and the manager (with the password the admin chose). */
  async create(input: CreateCompanyInput, actor: AuthContext) {
    const { username, email } = input.manager;
    const taken = await this.db.platform.user.findFirst({
      where: { OR: [{ username }, ...(email ? [{ email }] : [])] },
      select: { username: true },
    });
    if (taken) throw conflict(taken.username === username ? 'username.taken' : 'email.taken');
    const passwordHash = await hashPassword(input.manager.password);

    const tenant = await this.db.platform.$transaction(async (tx) => {
      const tenant = await tx.tenant.create({
        data: {
          nameAr: input.nameAr,
          nameEn: input.nameEn,
          vatNumber: input.vatNumber,
          crNumber: input.crNumber,
          subscriptionStart: toDate(input.subscriptionStart),
          subscriptionEnd: toDate(input.subscriptionEnd),
        },
      });
      let ownerRoleId = '';
      for (const preset of ROLE_PRESETS) {
        const role = await tx.role.create({
          data: {
            tenantId: tenant.id,
            key: preset.key,
            nameAr: preset.nameAr,
            nameEn: preset.nameEn,
            isSystem: preset.key === OWNER_ROLE_KEY,
            permissions: {
              create: preset.permissions.map((permission) => ({ tenantId: tenant.id, permission })),
            },
          },
        });
        if (preset.key === OWNER_ROLE_KEY) ownerRoleId = role.id;
      }
      await tx.taxRate.create({ data: { tenantId: tenant.id, ...DEFAULT_VAT } });
      await tx.user.create({
        data: {
          tenantId: tenant.id,
          roleId: ownerRoleId,
          name: input.manager.name,
          username: input.manager.username,
          email: email ?? null,
          phone: input.manager.phone ?? null,
          passwordHash,
          // The platform admin chose it: the manager replaces it at first sign-in (SECURITY.md M3).
          mustChangePassword: true,
          status: 'ACTIVE',
        },
      });
      return tenant;
    });

    await this.audit.log({
      tenantId: tenant.id,
      actorId: actor.userId,
      action: 'platform.company_created',
      entityType: 'Tenant',
      entityId: tenant.id,
      ip: actor.ip,
    });
    return { id: tenant.id };
  }

  async updateSubscription(id: string, input: UpdateSubscriptionInput, actor: AuthContext) {
    const exists = await this.db.platform.tenant.findUnique({ where: { id }, select: { id: true } });
    if (!exists) throw notFound();
    await this.db.platform.tenant.update({
      where: { id },
      data: {
        status: input.status,
        subscriptionStart: toDate(input.subscriptionStart),
        subscriptionEnd: toDate(input.subscriptionEnd),
      },
    });
    if (input.status === 'SUSPENDED') {
      // Suspension takes effect immediately: sign every user of the company out.
      await this.db.platform.session.deleteMany({ where: { user: { tenantId: id } } });
    }
    await this.audit.log({
      tenantId: id,
      actorId: actor.userId,
      action: 'platform.subscription_updated',
      entityType: 'Tenant',
      entityId: id,
      meta: { ...input },
      ip: actor.ip,
    });
  }

  /** The platform admin sets a new password for one of a company's managers. */
  async setManagerPassword(id: string, userId: string, password: string, actor: AuthContext) {
    const manager = await this.db.platform.user.findFirst({
      where: { id: userId, tenantId: id, role: { key: OWNER_ROLE_KEY } },
      select: { id: true },
    });
    if (!manager) throw notFound();
    await this.auth.setPasswordFor({ id: manager.id, tenantId: id }, password, actor, { mustChange: true });
  }
}
