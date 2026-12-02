import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { isPermission, OWNER_ROLE_KEY, PERMISSIONS, roleSchema } from '@zatca/shared';
import type { TenantAuth } from '../auth/auth.types.js';
import { RequirePermissions, Tenant } from '../auth/decorators.js';
import { AuditService } from '../common/audit.service.js';
import { DatabaseService } from '../common/database.service.js';
import { conflict, forbidden, notFound } from '../common/errors.js';
import { parse, parseId } from '../common/validate.js';
import { canGrantRole, forbiddenField, holdsAll } from './delegation.js';

@Controller('company/roles')
@RequirePermissions('users.manage')
export class RolesController {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  async list(@Tenant() auth: TenantAuth) {
    const roles = await this.db.tenant(auth.tenantId).role.findMany({
      orderBy: { createdAt: 'asc' },
      include: { permissions: { select: { permission: true } }, _count: { select: { users: true } } },
    });
    return roles.map(({ permissions, _count, ...role }) => ({
      ...role,
      permissions: role.key === OWNER_ROLE_KEY ? [...PERMISSIONS] : permissions.map((p) => p.permission).filter(isPermission),
      userCount: _count.users,
    }));
  }

  @Post()
  async create(@Body() body: unknown, @Tenant() auth: TenantAuth) {
    const input = parse(roleSchema, body);
    this.requireHeld(auth, input.permissions);
    const role = await this.db.tenant(auth.tenantId).role.create({
      data: {
        tenantId: auth.tenantId,
        nameAr: input.nameAr,
        nameEn: input.nameEn,
        permissions: { create: [...new Set(input.permissions)].map((permission) => ({ tenantId: auth.tenantId, permission })) },
      },
    });
    await this.log(auth, 'role.created', role.id, { permissions: input.permissions });
    return { id: role.id };
  }

  @Put(':id')
  @HttpCode(204)
  async update(@Param('id') id: string, @Body() body: unknown, @Tenant() auth: TenantAuth) {
    const roleId = parseId(id);
    const input = parse(roleSchema, body);
    const db = this.db.tenant(auth.tenantId);
    const role = await db.role.findFirst({ where: { id: roleId }, include: { permissions: true } });
    if (!role) throw notFound();
    if (role.isSystem) throw forbidden('role.system');
    // Editing your own role would let you widen (or accidentally strip) your own access.
    if (role.id === auth.roleId) throw forbidden('role.own');
    if (!canGrantRole(auth, role)) throw forbidden('role.beyondOwn');
    this.requireHeld(auth, input.permissions);

    await db.$transaction(async (tx) => {
      await tx.role.update({ where: { id: roleId }, data: { nameAr: input.nameAr, nameEn: input.nameEn } });
      await tx.rolePermission.deleteMany({ where: { roleId } });
      await tx.rolePermission.createMany({
        data: [...new Set(input.permissions)].map((permission) => ({ tenantId: auth.tenantId, roleId, permission })),
      });
    });
    await this.log(auth, 'role.updated', roleId, { permissions: input.permissions });
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id') id: string, @Tenant() auth: TenantAuth) {
    const roleId = parseId(id);
    const db = this.db.tenant(auth.tenantId);
    const role = await db.role.findFirst({
      where: { id: roleId },
      include: { permissions: true, _count: { select: { users: true } } },
    });
    if (!role) throw notFound();
    if (role.isSystem) throw forbidden('role.system');
    if (!canGrantRole(auth, role)) throw forbidden('role.beyondOwn');
    if (role._count.users > 0) throw conflict('role.inUse');
    await db.role.delete({ where: { id: roleId } });
    await this.log(auth, 'role.deleted', roleId);
  }

  /** Nobody puts a permission they don't hold into a role (SECURITY.md H2). */
  private requireHeld(auth: TenantAuth, permissions: readonly string[]) {
    if (!holdsAll(auth, permissions)) throw forbiddenField('permissions', 'role.beyondOwn');
  }

  private log(auth: TenantAuth, action: string, entityId: string, meta?: { permissions: string[] }) {
    return this.audit.log({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action,
      entityType: 'Role',
      entityId,
      ...(meta ? { meta } : {}),
      ip: auth.ip,
    });
  }
}
