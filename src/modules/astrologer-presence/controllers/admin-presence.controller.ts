import { Request, Response, NextFunction } from 'express';
import { PresenceStatus } from '@prisma/client';
import { createSuccessResponse } from '../../../common/types/api-response';
import { BadRequestError } from '../../../common/errors/app-error';
import { presenceService } from '../services/presence.service';

export class AdminPresenceController {
  /**
   * GET /api/v1/admin/astrologers/presence
   */
  async listLivePresences(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const q = req.query as any;
      const result = await presenceService.getAdminPresenceList({
        status: q.status as PresenceStatus | undefined,
        search: q.search,
        page: q.page ? Number(q.page) : 1,
        limit: q.limit ? Number(q.limit) : 20
      });

      res.status(200).json(
        createSuccessResponse(result, 'Admin astrologer presence list retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/v1/admin/astrologers/presence/analytics
   */
  async getAnalytics(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await presenceService.getAdminAnalytics();
      res.status(200).json(
        createSuccessResponse(result, 'Astrologer presence analytics retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/v1/admin/astrologers/:id/presence/history
   */
  async getHistory(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const rawId = String(req.params.id || '').trim();
      if (!/^\d+$/.test(rawId)) {
        throw new BadRequestError('Invalid astrologer ID', 'INVALID_ASTROLOGER_ID');
      }

      const q = req.query as any;
      const result = await presenceService.getAdminPresenceHistory(BigInt(rawId), {
        page: q.page ? Number(q.page) : 1,
        limit: q.limit ? Number(q.limit) : 20,
        from: q.from,
        to: q.to
      });

      res.status(200).json(
        createSuccessResponse(result, 'Astrologer presence history retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * PUT /api/v1/admin/astrologers/:id/presence/availability
   */
  async overrideAvailability(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const rawId = String(req.params.id || '').trim();
      if (!/^\d+$/.test(rawId)) {
        throw new BadRequestError('Invalid astrologer ID', 'INVALID_ASTROLOGER_ID');
      }

      const result = await presenceService.adminOverrideAvailability({
        astrologerId: BigInt(rawId),
        adminUserId: req.user!.userId,
        isAvailable: req.body.isAvailable,
        reason: req.body.reason,
        forceOffline: req.body.forceOffline
      });

      res.status(200).json(
        createSuccessResponse(result, 'Admin availability override applied successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }
}

export const adminPresenceController = new AdminPresenceController();
