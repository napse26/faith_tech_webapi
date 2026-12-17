import express from 'express';
import request from 'supertest';
import { prisma } from '../../src/config/database';
import {
  adminPoojaCategoryRoutes,
  adminPriestRoutes,
} from '../../src/modules/poojas/admin-pooja-masters.routes';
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

describe('M2: Puja Categories & Priests Directory RBAC + CRUD', () => {
  const app = express();
  app.use(express.json());
  app.use('/api/v1/admin/pooja-categories', adminPoojaCategoryRoutes);
  app.use('/api/v1/admin/priests', adminPriestRoutes);
  app.use(errorHandler);

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('GET /pooja-categories enforces poojas.read (403 denied, 200 allowed)', async () => {
    jest.spyOn(prisma.pooja_categories, 'findMany').mockResolvedValue([
      {
        category_id: 14,
        name: 'Navagraha Shanti',
        code: 'NAVAGRAHA_SHANTI',
        description: null,
        image_url: null,
        sort_order: 4,
        is_active: true,
        created_at: new Date(),
        _count: { poojas: 5 },
      } as never,
    ]);

    const denied = await request(app).get('/api/v1/admin/pooja-categories');
    expect(denied.status).toBe(403);

    const allowed = await request(app)
      .get('/api/v1/admin/pooja-categories')
      .set('x-test-perms', 'poojas.read');
    expect(allowed.status).toBe(200);
    expect(allowed.body.data.items[0]).toMatchObject({
      categoryId: '14',
      name: 'Navagraha Shanti',
      poojasCount: 5,
    });
  });

  it('POST /pooja-categories enforces poojas.manage (403 denied, 201 allowed)', async () => {
    jest.spyOn(prisma.pooja_categories, 'create').mockResolvedValue({
      category_id: 21,
      name: 'Rudrabhishek',
      code: 'RUDRABHISHEK',
      is_active: true,
    } as never);

    const denied = await request(app)
      .post('/api/v1/admin/pooja-categories')
      .set('x-test-perms', 'poojas.read')
      .send({ name: 'Rudrabhishek' });
    expect(denied.status).toBe(403);

    const allowed = await request(app)
      .post('/api/v1/admin/pooja-categories')
      .set('x-test-perms', 'poojas.manage')
      .send({ name: 'Rudrabhishek' });
    expect(allowed.status).toBe(201);
    expect(allowed.body.data.code).toBe('RUDRABHISHEK');
  });

  it('GET /priests enforces poojas.read (403 denied, 200 allowed)', async () => {
    jest.spyOn(prisma.priests, 'findMany').mockResolvedValue([
      {
        priest_id: 'p-1',
        name: 'Acharya Vedant',
        phone: '+919999999999',
        email: null,
        qualification: 'Shastri',
        temple_affiliation: 'Kashi Vishwanath',
        city: 'Varanasi',
        experience_years: 12,
        total_pujas_performed: 300,
        rating: '4.9',
        is_verified: true,
        is_active: true,
      } as never,
    ]);

    const denied = await request(app).get('/api/v1/admin/priests');
    expect(denied.status).toBe(403);

    const allowed = await request(app)
      .get('/api/v1/admin/priests')
      .set('x-test-perms', 'poojas.read');
    expect(allowed.status).toBe(200);
    expect(allowed.body.data.items[0]).toMatchObject({
      priestId: 'p-1',
      fullName: 'Acharya Vedant',
      city: 'Varanasi',
    });
  });

  it('POST /priests enforces poojas.manage (403 denied, 201 allowed)', async () => {
    jest.spyOn(prisma.priests, 'create').mockResolvedValue({
      priest_id: 'p-2',
      name: 'Pandit Sharma',
      phone: '+918888888888',
      is_verified: true,
      is_active: true,
    } as never);

    const denied = await request(app)
      .post('/api/v1/admin/priests')
      .set('x-test-perms', 'poojas.read')
      .send({ name: 'Pandit Sharma' });
    expect(denied.status).toBe(403);

    const allowed = await request(app)
      .post('/api/v1/admin/priests')
      .set('x-test-perms', 'poojas.manage')
      .send({ name: 'Pandit Sharma', phone: '+918888888888' });
    expect(allowed.status).toBe(201);
    expect(allowed.body.data.priestId).toBe('p-2');
  });
});
