import { Request, Response, NextFunction } from 'express';
import { createSuccessResponse } from '../../../common/types/api-response';
import { BadRequestError } from '../../../common/errors/app-error';
import { presenceService } from '../services/presence.service';
import { PRESENCE_CONFIG } from '../constants/presence.constants';

export class CustomerPresenceController {
  /**
   * GET /api/v1/astrologers/online
   */
  async getOnlineAstrologers(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const q = req.query as any;
      const result = await presenceService.getOnlineAstrologers({
        page: q.page ? Number(q.page) : 1,
        limit: q.limit ? Number(q.limit) : 20,
        sortBy: q.sortBy || 'default',
        minRating: q.minRating !== undefined ? Number(q.minRating) : undefined,
        specializationId: q.specializationId ? Number(q.specializationId) : undefined,
        languageId: q.languageId ? Number(q.languageId) : undefined,
        consultationType: q.consultationType,
        search: q.search
      });

      res.status(200).json(
        createSuccessResponse(result, 'Online astrologers retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/v1/astrologers/:id/presence
   */
  async getSinglePresence(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const rawId = String(req.params.id || '').trim();
      if (!/^\d+$/.test(rawId)) {
        throw new BadRequestError('Invalid astrologer ID', 'INVALID_ASTROLOGER_ID');
      }

      const result = await presenceService.getSingleAstrologerPresence(BigInt(rawId));
      res.status(200).json(
        createSuccessResponse(result, 'Astrologer presence retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/v1/astrologers/presence/bulk (?ids=1,2,3 or ?astrologerIds=1,2,3)
   * Also supports POST /api/v1/astrologers/presence/bulk ({ astrologerIds: [1, 2, 3] })
   */
  async getBulkPresence(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      let rawTokens: string[] = [];

      if (Array.isArray(req.body?.astrologerIds)) {
        rawTokens = req.body.astrologerIds.map((v: any) => String(v));
      } else if (Array.isArray(req.query.astrologerIds)) {
        rawTokens = (req.query.astrologerIds as string[]).flatMap((s) => String(s).split(','));
      } else if (typeof req.query.astrologerIds === 'string') {
        rawTokens = req.query.astrologerIds.split(',');
      } else if (typeof req.query.ids === 'string') {
        rawTokens = req.query.ids.split(',');
      }

      const parsedIds: bigint[] = [];
      for (const token of rawTokens) {
        const cleaned = token.trim();
        if (/^\d+$/.test(cleaned)) {
          parsedIds.push(BigInt(cleaned));
        }
      }

      if (parsedIds.length === 0) {
        throw new BadRequestError(
          'Please provide at least one valid astrologer ID via ids or astrologerIds',
          'INVALID_ASTROLOGER_IDS'
        );
      }

      if (parsedIds.length > PRESENCE_CONFIG.MAX_BULK_IDS) {
        throw new BadRequestError(
          `Maximum ${PRESENCE_CONFIG.MAX_BULK_IDS} astrologer IDs allowed per bulk request`,
          'TOO_MANY_IDS'
        );
      }

      const presences = await presenceService.getBulkAstrologerPresence(parsedIds);
      res.status(200).json(
        createSuccessResponse(
          {
            presences,
            count: presences.length,
            timestamp: new Date().toISOString()
          },
          'Bulk astrologer presence retrieved successfully',
          req.traceId
        )
      );
    } catch (error) {
      next(error);
    }
  }
}

export const customerPresenceController = new CustomerPresenceController();
