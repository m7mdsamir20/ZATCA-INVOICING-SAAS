import { Injectable } from '@nestjs/common';
import { OWNER_ROLE_KEY, ROLE_PRESETS, type CreateCompanyInput, type UpdateSubscriptionInput } from '@zatca/shared';
import { AuditService } from '../common/audit.service.js';
import { DatabaseService } from '../common/database.service.js';
import { conflict, notFound } from '../common/errors.js';
import { AuthService } from '../auth/auth.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { SessionService } from '../auth/session.service.js';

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
    private readonly sessions: SessionService,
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

  /** Creates the company, its preset roles, the default VAT rate and the manager, then invites them. */
  async create(input: CreateCompanyInput, actor: AuthContext) {
    const taken = await this.db.platform.user.findFirst({
      where: { OR: [{ username: input.manager.username }, { email: input.manager.email }] },
      select: { username: true },
    });
    if (taken) throw conflict(taken.username === input.manager.username ? 'username.taken' : 'email.taken');

    const { tenant, managerId } = await this.db.platform.$transaction(async (tx) => {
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
      const manager = await tx.user.create({
        data: {
          tenantId: tenant.id,
          roleId: ownerRoleId,
          name: input.manager.name,
          username: input.manager.username,
          email: input.manager.email,
          phone: input.manager.phone ?? null,
          status: 'INVITED',
        },
      });
      return { tenant, managerId: manager.id };
    });

    await this.auth.sendPasswordLink(managerId, 'INVITE');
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

  async resendManagerInvite(id: string, userId: string, actor: AuthContext) {
    const manager = await this.db.platform.user.findFirst({
      where: { id: userId, tenantId: id, role: { key: OWNER_ROLE_KEY }, status: 'INVITED' },
      select: { id: true },
    });
    if (!manager) throw notFound();
    await this.auth.sendPasswordLink(manager.id, 'INVITE');
    await this.sessions.destroyAllForUser(manager.id);
    await this.audit.log({
      tenantId: id,
      actorId: actor.userId,
      action: 'platform.manager_invite_resent',
      entityType: 'User',
      entityId: manager.id,
      ip: actor.ip,
    });
  }
}
