import { Request, Response, NextFunction } from 'express';
import { createSuccessResponse } from '../../../common/types/api-response';
import { presenceService } from '../services/presence.service';

export class AstrologerPresenceController {
  /**
   * 1. POST /api/v1/astrologer/presence/online
   */
  async goOnline(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await presenceService.goOnline(req.user!.userId, {
        deviceId: req.body?.deviceId,
        socketSessionId: req.body?.socketSessionId,
        fallbackSessionId: req.user!.sessionId
      });

      res.status(200).json(
        createSuccessResponse(result, 'Astrologer is now online', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 2. POST /api/v1/astrologer/presence/offline
   */
  async goOffline(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await presenceService.goOffline(req.user!.userId, {
        deviceId: req.body?.deviceId,
        allDevices: req.body?.allDevices,
        fallbackSessionId: req.user!.sessionId
      });

      res.status(200).json(
        createSuccessResponse(result, 'Astrologer presence updated', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 3. POST /api/v1/astrologer/presence/heartbeat
   */
  async heartbeat(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await presenceService.heartbeat(req.user!.userId, req.body.deviceId);
      res.status(200).json(
        createSuccessResponse(result, 'Heartbeat recorded successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 4. PUT /api/v1/astrologer/presence/availability
   */
  async updateAvailability(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await presenceService.updateAvailability(req.user!.userId, {
        isAvailable: req.body.isAvailable,
        deviceId: req.body?.deviceId,
        fallbackSessionId: req.user!.sessionId
      });

      res.status(200).json(
        createSuccessResponse(result, 'Astrologer availability updated successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 5. PUT /api/v1/astrologer/presence/break
   */
  async startBreak(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await presenceService.startBreak(req.user!.userId, {
        reason: req.body?.reason,
        durationMinutes: req.body?.durationMinutes,
        deviceId: req.body?.deviceId,
        fallbackSessionId: req.user!.sessionId
      });

      res.status(200).json(
        createSuccessResponse(result, 'Astrologer is now on break', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 6. PUT /api/v1/astrologer/presence/resume
   */
  async resumeAfterBreak(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await presenceService.resumeAfterBreak(req.user!.userId, {
        deviceId: req.body?.deviceId
      });

      res.status(200).json(
        createSuccessResponse(result, 'Astrologer resumed after break', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 7. GET /api/v1/astrologer/presence/me
   */
  async getOwnPresence(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await presenceService.getOwnPresence(req.user!.userId);
      res.status(200).json(
        createSuccessResponse(result, 'Astrologer presence retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }
}

export const astrologerPresenceController = new AstrologerPresenceController();
