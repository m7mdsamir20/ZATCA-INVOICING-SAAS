import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, createCompany, createPlatformAdmin, createTestContext, login, testPassword, unique, type TestCompany, type TestContext } from './helpers.js';

let ctx: TestContext;
let a: TestCompany;
let b: TestCompany;

const company = (extra: Record<string, unknown> = {}) => ({
  type: 'COMPANY',
  nameAr: `عميل ${unique()}`,
  nameEn: `Customer ${unique()}`,
  vatNumber: '399999999800003',
  city: 'الرياض',
  ...extra,
});
const person = (extra: Record<string, unknown> = {}) => ({ type: 'INDIVIDUAL', nameAr: `فرد ${unique()}`, nameEn: `Person ${unique()}`, city: 'جدة', ...extra });

async function newCustomer(co: TestCompany, body: Record<string, unknown> = company()): Promise<string> {
  const res = await call(ctx, 'POST', '/api/customers', { cookie: co.managerCookie, body });
  expect(res.status).toBe(201);
  return res.body.id;
}
async function newProject(co: TestCompany, customerId: string, name = `مشروع ${unique()}`): Promise<string> {
  const res = await call(ctx, 'POST', '/api/projects', { cookie: co.managerCookie, body: { name, customerId } });
  expect(res.status).toBe(201);
  return res.body.id;
}

beforeAll(async () => {
  ctx = await createTestContext();
  const admin = await createPlatformAdmin(ctx);
  a = await createCompany(ctx, admin.cookie);
  b = await createCompany(ctx, admin.cookie);
});
afterAll(async () => {
  await ctx.close();
});

describe('customers', () => {
  it('creates, reads and edits a customer; cleared fields become empty', async () => {
    const id = await newCustomer(a, company({ phone: '0551234567', notes: 'ملاحظة', street: 'شارع 1' }));
    const got = await call(ctx, 'GET', `/api/customers/${id}`, { cookie: a.managerCookie });
    expect(got.status).toBe(200);
    expect(got.body).toMatchObject({ type: 'COMPANY', phone: '0551234567', notes: 'ملاحظة', street: 'شارع 1', projects: [] });

    const put = await call(ctx, 'PUT', `/api/customers/${id}`, { cookie: a.managerCookie, body: company({ nameAr: 'اسم جديد', phone: '', notes: '' }) });
    expect(put.status).toBe(204);
    const after = (await call(ctx, 'GET', `/api/customers/${id}`, { cookie: a.managerCookie })).body;
    expect(after).toMatchObject({ nameAr: 'اسم جديد', phone: null, notes: null, street: null });
    const audit = await ctx.db.auditLog.findMany({ where: { entityId: id }, select: { action: true } });
    expect(audit.map((e) => e.action).sort()).toEqual(['customer.created', 'customer.updated']);
  });

  it('requires the VAT number for a company, not for an individual, and validates the fields', async () => {
    const noVat = await call(ctx, 'POST', '/api/customers', { cookie: a.managerCookie, body: company({ vatNumber: '' }) });
    expect(noVat.status).toBe(400);
    expect(noVat.body.fields.vatNumber).toBe('vatNumber.required');

    expect((await call(ctx, 'POST', '/api/customers', { cookie: a.managerCookie, body: person() })).status).toBe(201);

    const bad = await call(ctx, 'POST', '/api/customers', {
      cookie: a.managerCookie,
      body: company({ type: 'OTHER', vatNumber: '123', crNumber: '12', phone: '123', email: 'x', buildingNumber: '12', postalCode: '1', city: '' }),
    });
    expect(bad.status).toBe(400);
    expect(Object.keys(bad.body.fields).sort()).toEqual(['buildingNumber', 'city', 'crNumber', 'email', 'phone', 'postalCode', 'type', 'vatNumber']);
  });

  it('lists with search, type filter and server-side pages', async () => {
    const tag = unique();
    for (let i = 0; i < 3; i++) await newCustomer(a, company({ nameEn: `Paged ${tag} ${i}` }));
    await newCustomer(a, person({ nameEn: `Paged ${tag} person` }));

    const first = await call(ctx, 'GET', `/api/customers?q=${tag}&pageSize=5&page=1`, { cookie: a.managerCookie });
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ total: 4, page: 1, pageSize: 5 });
    expect(first.body.items).toHaveLength(4);
    // Newest first.
    expect(first.body.items[0].nameEn).toBe(`Paged ${tag} person`);

    const page2 = (await call(ctx, 'GET', `/api/customers?q=${tag}&pageSize=5&page=2`, { cookie: a.managerCookie })).body;
    expect(page2).toMatchObject({ total: 4, items: [] });

    const companies = (await call(ctx, 'GET', `/api/customers?q=${tag}&type=COMPANY`, { cookie: a.managerCookie })).body;
    expect(companies.total).toBe(3);

    // Bad paging values fall back to defaults instead of failing.
    const odd = await call(ctx, 'GET', `/api/customers?q=${tag}&page=abc&pageSize=9999&type=nope`, { cookie: a.managerCookie });
    expect(odd.status).toBe(200);
    expect(odd.body).toMatchObject({ page: 1, pageSize: 25, total: 4 });
  });
});

describe('projects and purchase orders', () => {
  it('links customer → project → purchase order, with counts and filters', async () => {
    const customerId = await newCustomer(a);
    const projectId = await newProject(a, customerId, 'برج الأعمال');
    const po = await call(ctx, 'POST', '/api/purchase-orders', { cookie: a.managerCookie, body: { number: 'PO-1001', projectId } });
    expect(po.status).toBe(201);

    const projects = (await call(ctx, 'GET', `/api/projects?customerId=${customerId}`, { cookie: a.managerCookie })).body;
    expect(projects.items).toMatchObject([{ id: projectId, name: 'برج الأعمال', customer: { id: customerId }, _count: { purchaseOrders: 1 } }]);

    const byCustomer = (await call(ctx, 'GET', `/api/purchase-orders?customerId=${customerId}`, { cookie: a.managerCookie })).body;
    expect(byCustomer.items).toMatchObject([{ number: 'PO-1001', project: { id: projectId, customer: { id: customerId } } }]);
    const search = (await call(ctx, 'GET', `/api/purchase-orders?q=PO-1001&projectId=${projectId}`, { cookie: a.managerCookie })).body;
    expect(search.total).toBe(1);

    const customer = (await call(ctx, 'GET', `/api/customers/${customerId}`, { cookie: a.managerCookie })).body;
    expect(customer.projects).toMatchObject([{ id: projectId, _count: { purchaseOrders: 1 } }]);

    const options = (await call(ctx, 'GET', `/api/projects/options?customerId=${customerId}`, { cookie: a.managerCookie })).body;
    expect(options.map((p: { id: string }) => p.id)).toEqual([projectId]);
  });

  it('refuses duplicates within the same parent', async () => {
    const customerId = await newCustomer(a);
    await newProject(a, customerId, 'مشروع مكرر');
    const dup = await call(ctx, 'POST', '/api/projects', { cookie: a.managerCookie, body: { name: 'مشروع مكرر', customerId } });
    expect(dup.status).toBe(409);
    expect(dup.body.error).toBe('project.taken');
    // Same name for another customer is fine.
    await newProject(a, await newCustomer(a), 'مشروع مكرر');

    const projectId = await newProject(a, customerId);
    expect((await call(ctx, 'POST', '/api/purchase-orders', { cookie: a.managerCookie, body: { number: 'PO-7', projectId } })).status).toBe(201);
    const poDup = await call(ctx, 'POST', '/api/purchase-orders', { cookie: a.managerCookie, body: { number: 'PO-7', projectId } });
    expect(poDup.status).toBe(409);
    expect(poDup.body.error).toBe('purchaseOrder.taken');
  });

  it('edits a project and a purchase order', async () => {
    const c1 = await newCustomer(a);
    const c2 = await newCustomer(a);
    const projectId = await newProject(a, c1);
    expect((await call(ctx, 'PUT', `/api/projects/${projectId}`, { cookie: a.managerCookie, body: { name: 'اسم معدّل', customerId: c2 } })).status).toBe(204);
    expect(await ctx.db.project.findUnique({ where: { id: projectId } })).toMatchObject({ name: 'اسم معدّل', customerId: c2 });

    const poId = (await call(ctx, 'POST', '/api/purchase-orders', { cookie: a.managerCookie, body: { number: 'PO-A', projectId } })).body.id;
    expect((await call(ctx, 'PUT', `/api/purchase-orders/${poId}`, { cookie: a.managerCookie, body: { number: 'PO-B', projectId } })).status).toBe(204);
    expect((await ctx.db.purchaseOrder.findUnique({ where: { id: poId } }))!.number).toBe('PO-B');
  });
});

describe('isolation between companies', () => {
  it("another company's records are not found, cannot be linked to, and never appear in lists", async () => {
    const customerId = await newCustomer(a);
    const projectId = await newProject(a, customerId);
    const poId = (await call(ctx, 'POST', '/api/purchase-orders', { cookie: a.managerCookie, body: { number: 'PO-ISO', projectId } })).body.id;

    expect((await call(ctx, 'GET', `/api/customers/${customerId}`, { cookie: b.managerCookie })).status).toBe(404);
    expect((await call(ctx, 'PUT', `/api/customers/${customerId}`, { cookie: b.managerCookie, body: company() })).status).toBe(404);
    expect((await call(ctx, 'PUT', `/api/projects/${projectId}`, { cookie: b.managerCookie, body: { name: 'x x', customerId } })).status).toBe(404);
    expect((await call(ctx, 'PUT', `/api/purchase-orders/${poId}`, { cookie: b.managerCookie, body: { number: 'X', projectId } })).status).toBe(404);

    // B cannot attach its own records to A's customer or project.
    const linkCustomer = await call(ctx, 'POST', '/api/projects', { cookie: b.managerCookie, body: { name: 'تسلل', customerId } });
    expect(linkCustomer.status).toBe(400);
    expect(linkCustomer.body.fields.customerId).toBe('customer.notFound');
    const linkProject = await call(ctx, 'POST', '/api/purchase-orders', { cookie: b.managerCookie, body: { number: 'X', projectId } });
    expect(linkProject.status).toBe(400);
    expect(linkProject.body.fields.projectId).toBe('project.notFound');

    // Moving B's project under A's customer is refused too.
    const bProject = await newProject(b, await newCustomer(b));
    expect((await call(ctx, 'PUT', `/api/projects/${bProject}`, { cookie: b.managerCookie, body: { name: 'x x', customerId } })).status).toBe(400);

    for (const path of ['/api/customers', '/api/customers/options', '/api/projects', '/api/projects/options', `/api/projects?customerId=${customerId}`, '/api/purchase-orders', `/api/purchase-orders?projectId=${projectId}`]) {
      const res = await call(ctx, 'GET', path, { cookie: b.managerCookie });
      expect(res.status).toBe(200);
      const text = JSON.stringify(res.body);
      expect(text).not.toContain(customerId);
      expect(text).not.toContain(projectId);
      expect(text).not.toContain(poId);
    }
  });
});

describe('permissions', () => {
  it('needs masterdata.manage (the viewer and collector roles do not have it)', async () => {
    const roles = (await call(ctx, 'GET', '/api/company/roles', { cookie: a.managerCookie })).body as { id: string; key: string }[];
    const branchId = (await call(ctx, 'POST', '/api/company/branches', { cookie: a.managerCookie, body: { nameAr: 'فرع', nameEn: 'Branch', city: 'الرياض' } })).body.id;
    for (const key of ['viewer', 'collector']) {
      const username = `${key}-${unique()}`;
      const password = testPassword();
      const created = await call(ctx, 'POST', '/api/company/users', {
        cookie: a.managerCookie,
        body: { name: key, username, password, roleId: roles.find((r) => r.key === key)!.id, branchIds: [branchId] },
      });
      expect(created.status).toBe(201);
      const cookie = await login(ctx, username, password);
      expect((await call(ctx, 'GET', '/api/customers', { cookie })).status).toBe(403);
      expect((await call(ctx, 'POST', '/api/customers', { cookie, body: person() })).status).toBe(403);
      expect((await call(ctx, 'GET', '/api/projects', { cookie })).status).toBe(403);
      expect((await call(ctx, 'POST', '/api/purchase-orders', { cookie, body: { number: 'X', projectId: 'x' } })).status).toBe(403);
    }
  });

  it('the data-entry role can manage them', async () => {
    const roles = (await call(ctx, 'GET', '/api/company/roles', { cookie: a.managerCookie })).body as { id: string; key: string }[];
    const branchId = (await call(ctx, 'POST', '/api/company/branches', { cookie: a.managerCookie, body: { nameAr: 'فرع', nameEn: 'Branch', city: 'الرياض' } })).body.id;
    const username = `entry-${unique()}`;
    const password = testPassword();
    await call(ctx, 'POST', '/api/company/users', {
      cookie: a.managerCookie,
      body: { name: 'entry', username, password, roleId: roles.find((r) => r.key === 'data_entry')!.id, branchIds: [branchId] },
    });
    const cookie = await login(ctx, username, password);
    expect((await call(ctx, 'POST', '/api/customers', { cookie, body: person() })).status).toBe(201);
  });
});
