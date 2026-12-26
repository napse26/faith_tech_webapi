import express from 'express';
import request from 'supertest';
import { prisma } from '../../src/config/database';
import { adminPoojaRoutes } from '../../src/modules/poojas/admin-pooja.routes';
import { adminPoojaPresetsRoutes } from '../../src/modules/poojas/admin-pooja-presets.routes';
import { errorHandler } from '../../src/common/middleware/error-handler';

jest.mock('../../src/common/middleware/auth.middleware', () => ({
  authenticateAdmin: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    const permsHeader = req.headers['x-test-perms'];
    const perms = typeof permsHeader === 'string' && permsHeader ? permsHeader.split(',') : [];
    req.user = {
      userId: 542n,
      role: 'ADMIN',
      permissions: perms,
      groups: [],
      isSuperAdmin: false,
    } as never;
    next();
  },
  requirePermission:
    (perm: string) =>
    (req: express.Request, res: express.Response, next: express.NextFunction) => {
      const perms = req.user?.permissions ?? [];
      if (!perms.includes(perm)) {
        res.status(403).json({ success: false, message: `Missing ${perm}` });
        return;
      }
      next();
    },
}));

describe('Prompt 1: Admin Pooja Detail & Reusable Presets RBAC', () => {
  const app = express();
  app.use(express.json());
  app.use('/api/v1/admin/poojas/presets', adminPoojaPresetsRoutes);
  app.use('/api/v1/admin/poojas', adminPoojaRoutes);
  app.use(errorHandler);

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('GET /admin/poojas/presets enforces poojas.read (403 denied, 200 allowed)', async () => {
    jest.spyOn(prisma.platform_settings, 'findUnique').mockResolvedValue({
      key: 'pooja_catalog_presets',
      value_json: {
        benefits: [{ id: 'b1', title: 'Peace', description: 'Calmness', iconKey: 'peace' }],
        includedItems: [{ id: 'i1', icon: '📜', title: 'Sankalp', description: 'Live chant' }],
        packageTemplates: [],
      },
    } as never);
    jest.spyOn(prisma.pooja_faqs, 'findMany').mockResolvedValue([] as never);
    jest.spyOn(prisma.pooja_participation_steps, 'findMany').mockResolvedValue([] as never);

    const denied = await request(app).get('/api/v1/admin/poojas/presets');
    expect(denied.status).toBe(403);

    const allowed = await request(app)
      .get('/api/v1/admin/poojas/presets')
      .set('x-test-perms', 'poojas.read');
    expect(allowed.status).toBe(200);
    expect(allowed.body.data.benefits[0].title).toBe('Peace');
  });

  it('PUT /admin/poojas/presets enforces poojas.manage (403 denied, 200 allowed)', async () => {
    jest.spyOn(prisma.platform_settings, 'findUnique').mockResolvedValue(null);
    jest.spyOn(prisma, '$transaction').mockImplementation(async (fn: any) =>
      fn({
        platform_settings: { upsert: jest.fn().mockResolvedValue({}) },
        pooja_faqs: { deleteMany: jest.fn(), createMany: jest.fn() },
        pooja_participation_steps: { deleteMany: jest.fn(), createMany: jest.fn() },
      })
    );
    jest.spyOn(prisma.pooja_faqs, 'findMany').mockResolvedValue([] as never);
    jest.spyOn(prisma.pooja_participation_steps, 'findMany').mockResolvedValue([] as never);

    const denied = await request(app)
      .put('/api/v1/admin/poojas/presets')
      .set('x-test-perms', 'poojas.read')
      .send({ benefits: [] });
    expect(denied.status).toBe(403);

    const allowed = await request(app)
      .put('/api/v1/admin/poojas/presets')
      .set('x-test-perms', 'poojas.manage')
      .send({
        benefits: [{ id: 'b1', title: 'Prosperity', description: 'Wealth', iconKey: 'prosperity' }],
      });
    expect(allowed.status).toBe(200);
    expect(allowed.body.data.benefits[0].title).toBe('Prosperity');
  });

  it('GET /admin/poojas/:poojaId returns full detail when allowed', async () => {
    jest.spyOn(prisma.poojas, 'findUnique').mockResolvedValue({
      pooja_id: 'pooja-1',
      title: 'Maha Rudrabhishek',
      priests: { priest_id: 'pr-1', name: 'Acharya Vedant' },
      pooja_packages: [],
      pooja_slots: [],
      pooja_faqs: [],
      pooja_participation_steps: [],
    } as never);

    const denied = await request(app).get('/api/v1/admin/poojas/pooja-1');
    expect(denied.status).toBe(403);

    const allowed = await request(app)
      .get('/api/v1/admin/poojas/pooja-1')
      .set('x-test-perms', 'poojas.read');
    expect(allowed.status).toBe(200);
    expect(allowed.body.data.title).toBe('Maha Rudrabhishek');
    expect(allowed.body.data.priests.name).toBe('Acharya Vedant');
  });
});
