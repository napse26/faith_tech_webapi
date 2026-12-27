import express from 'express';
import request from 'supertest';
import { prisma } from '../../src/config/database';
import { astrologerService } from '../../src/modules/astrologers/astrologer.service';
import { requirePermission } from '../../src/common/middleware/auth.middleware';
import { adminAstrologerController } from '../../src/modules/astrologers/admin-astrologer.controller';
import { errorHandler } from '../../src/common/middleware/error-handler';

describe('M1-S2: Astrologer Performance Read Endpoint & Permission Gate', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('aggregates real chat_sessions, astrologer minutes, and common_reviews', async () => {
    jest.spyOn(prisma.astrologers, 'findUnique').mockResolvedValue({
      astrologer_id: 6n,
      avg_rating: '4.5',
      total_reviews: 2,
      total_call_minutes: 30,
      total_video_minutes: 15,
    } as never);

    jest
      .spyOn(prisma.chat_sessions, 'count')
      .mockResolvedValueOnce(10 as never) // totalRequested
      .mockResolvedValueOnce(8 as never); // acceptedCount

    jest.spyOn(prisma.chat_sessions, 'aggregate').mockResolvedValue({
      _count: { chat_session_id: 7 },
      _sum: {
        billable_minutes: 55,
        gross_amount: '2500.00',
        platform_commission: '500.00',
        astrologer_earning: '2000.00',
      },
    } as never);

    jest.spyOn(prisma.common_reviews, 'aggregate').mockResolvedValue({
      _count: { review_id: 4 },
      _avg: { rating: 4.75 },
    } as never);

    const perf = await astrologerService.adminGetPerformance(6n);
    expect(perf).toEqual({
      totalConsultations: 7,
      totalMinutes: 100, // 55 + 30 + 15
      grossBillingInr: '2500.00',
      platformCommissionInr: '500.00',
      netEarningsInr: '2000.00',
      acceptanceRatePct: 80,
      avgRating: 4.75,
      totalReviews: 4,
    });
  });

  it('returns 404 when astrologer does not exist', async () => {
    jest.spyOn(prisma.astrologers, 'findUnique').mockResolvedValue(null);
    await expect(astrologerService.adminGetPerformance(99999n)).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it('enforces astrologers.read permission (allows 200 and denies 403)', async () => {
    const buildTestApp = (permissions: string[]) => {
      const app = express();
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
      app.get(
        '/api/v1/admin/astrologers/:astrologerId/performance',
        requirePermission('astrologers.read'),
        adminAstrologerController.getPerformance
      );
      app.use(errorHandler);
      return app;
    };

    jest.spyOn(astrologerService, 'adminGetPerformance').mockResolvedValue({
      totalConsultations: 3,
      totalMinutes: 40,
      grossBillingInr: '1000.00',
      platformCommissionInr: '200.00',
      netEarningsInr: '800.00',
      acceptanceRatePct: 100,
      avgRating: 5,
      totalReviews: 1,
    });

    const deniedRes = await request(buildTestApp(['kyc.read'])).get(
      '/api/v1/admin/astrologers/6/performance'
    );
    expect(deniedRes.status).toBe(403);

    const allowedRes = await request(buildTestApp(['astrologers.read'])).get(
      '/api/v1/admin/astrologers/6/performance'
    );
    expect(allowedRes.status).toBe(200);
    expect(allowedRes.body.data.grossBillingInr).toBe('1000.00');
  });
});
