import express from 'express';
import request from 'supertest';
import { prisma } from '../../src/config/database';
import { astrologerService } from '../../src/modules/astrologers/astrologer.service';
import { requirePermission } from '../../src/common/middleware/auth.middleware';
import { validate } from '../../src/common/middleware/validate';
import { adminUpdatePostApprovalSchema } from '../../src/modules/astrologers/astrologer.schemas';
import { adminAstrologerController } from '../../src/modules/astrologers/admin-astrologer.controller';
import { errorHandler } from '../../src/common/middleware/error-handler';

describe('M1-S3: Post-Approval Commission & Rate Override (No Admin Cap)', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('updates commission, uncapped rates, featured flag, and writes status history', async () => {
    jest.spyOn(prisma.astrologers, 'findUnique').mockResolvedValue({
      astrologer_id: 6n,
      onboarding_status: 'SELECTED',
      commission_percentage: '20.00',
      chat_rate: '45.00',
      call_rate: '60.00',
      video_rate: '90.00',
      is_featured: false,
      rate_tier_label: null,
      admin_notes: null,
    } as never);

    const updateSpy = jest.spyOn(prisma.astrologers, 'update').mockResolvedValue({
      astrologer_id: 6n,
      commission_percentage: '15.00',
      chat_rate: '5000.00',
      call_rate: '60.00',
      video_rate: '90.00',
      is_featured: true,
      rate_tier_label: 'Celebrity Acharya',
      admin_notes: null,
    } as never);

    const historySpy = jest
      .spyOn(prisma.astrologer_status_history, 'create')
      .mockResolvedValue({ id: 'hist-1' } as never);

    const res = await astrologerService.adminUpdatePostApproval(6n, 542n, {
      commissionPercentage: 15,
      chatRate: 5000,
      isFeatured: true,
      rateTierLabel: 'Celebrity Acharya',
    });

    expect(updateSpy).toHaveBeenCalledTimes(1);
    expect(historySpy).toHaveBeenCalledTimes(1);
    expect(res.after.chat_rate).toBe('5000.00');
    expect(res.after.is_featured).toBe(true);
  });

  it('enforces astrologers.edit permission (allows 200 and denies 403)', async () => {
    const buildTestApp = (permissions: string[]) => {
      const app = express();
      app.use(express.json());
      app.use((req, _res, next) => {
        req.user = {
          userId: 542n,
          role: 'ADMIN',
          permissions,
          groups: [],
          isSuperAdmin: false,
        } as never;
        next();
      });
      app.patch(
        '/api/v1/admin/astrologers/:astrologerId',
        requirePermission('astrologers.edit'),
        validate({ body: adminUpdatePostApprovalSchema }),
        adminAstrologerController.updatePostApproval
      );
      app.use(errorHandler);
      return app;
    };

    jest.spyOn(astrologerService, 'adminUpdatePostApproval').mockResolvedValue({
      before: {} as never,
      after: {
        astrologer_id: '6',
        commission_percentage: '18.00' as never,
        chat_rate: '2500.00' as never,
        call_rate: '60.00' as never,
        video_rate: '90.00' as never,
        is_featured: true,
        rate_tier_label: 'VIP',
        admin_notes: null,
      },
    });

    const deniedRes = await request(buildTestApp(['astrologers.read']))
      .patch('/api/v1/admin/astrologers/6')
      .send({ chatRate: 2500 });
    expect(deniedRes.status).toBe(403);

    const allowedRes = await request(buildTestApp(['astrologers.edit']))
      .patch('/api/v1/admin/astrologers/6')
      .send({ commissionPercentage: 18, chatRate: 2500, isFeatured: true, rateTierLabel: 'VIP' });
    expect(allowedRes.status).toBe(200);
    expect(allowedRes.body.data.after.rate_tier_label).toBe('VIP');
  });
});
