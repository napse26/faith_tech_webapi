import { Request, Response, NextFunction } from 'express';
import { partnerService } from './partner.service';
import { pushNotificationService } from '../notifications/push-notification.service';
import { createSuccessResponse } from '../../common/types/api-response';

export const partnerController = {
  async getMasters(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await partnerService.getMasters();
      res.status(200).json(createSuccessResponse(data, 'Masters fetched', req.traceId));
    } catch (err) {
      next(err);
    }
  },

  async getBootstrap(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await partnerService.getBootstrap(req.user!.userId);
      res.status(200).json(createSuccessResponse(data, 'Partner bootstrap fetched', req.traceId));
    } catch (err) {
      next(err);
    }
  },

  async saveDraft(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await partnerService.saveApplicationDraft(req.user!.userId, req.body);
      res.status(200).json(createSuccessResponse(data, 'Application draft saved', req.traceId));
    } catch (err) {
      next(err);
    }
  },

  async updatePublicProfile(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await partnerService.updatePublicProfile(req.user!.userId, req.body);
      res.status(200).json(createSuccessResponse(data, 'Public profile saved successfully', req.traceId));
    } catch (err) {
      next(err);
    }
  },

  async submitApplication(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await partnerService.submitApplication(req.user!.userId);
      res.status(200).json(createSuccessResponse(data, 'Application submitted', req.traceId));
    } catch (err) {
      next(err);
    }
  },

  async getApplicationStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await partnerService.getApplicationStatus(req.user!.userId);
      res.status(200).json(createSuccessResponse(data, 'Application status fetched', req.traceId));
    } catch (err) {
      next(err);
    }
  },

  async reapplyApplication(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await partnerService.reapplyApplication(req.user!.userId);
      res.status(200).json(createSuccessResponse(data, 'Application reopened for re-application', req.traceId));
    } catch (err) {
      next(err);
    }
  },

  async requestInterviewReschedule(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await partnerService.requestInterviewReschedule(req.user!.userId, req.body);
      res.status(200).json(createSuccessResponse(data, 'Reschedule requested', req.traceId));
    } catch (err) {
      next(err);
    }
  },

  async markInterviewCompleted(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await partnerService.markInterviewCompleted(req.user!.userId);
      res.status(200).json(createSuccessResponse(data, 'Interview marked completed; evaluation pending', req.traceId));
    } catch (err) {
      next(err);
    }
  },

  async getConsultationSettings(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await partnerService.getConsultationSettings(req.user!.userId);
      res.status(200).json(createSuccessResponse(data, 'Consultation settings fetched', req.traceId));
    } catch (err) {
      next(err);
    }
  },

  async updateConsultationSettings(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await partnerService.updateConsultationSettings(
        req.user!.userId,
        req.body,
        req.astrologerAuth?.astrologerId
      );
      res.status(200).json(createSuccessResponse(data, 'Consultation settings updated', req.traceId));
    } catch (err) {
      next(err);
    }
  },

  async updateKycAndBank(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await partnerService.updateKycAndBank(req.user!.userId, req.body);
      res.status(200).json(createSuccessResponse(data, 'KYC & bank details saved', req.traceId));
    } catch (err) {
      next(err);
    }
  },

  async uploadCancelledCheque(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await partnerService.uploadCancelledCheque(req.user!.userId, req.body);
      res.status(200).json(createSuccessResponse(data, 'Cancelled cheque copy uploaded successfully', req.traceId));
    } catch (err) {
      next(err);
    }
  },

  async submitFinalVerification(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await partnerService.submitFinalVerification(req.user!.userId);
      res.status(200).json(createSuccessResponse(data, 'Submitted for final verification', req.traceId));
    } catch (err) {
      next(err);
    }
  },

  async acknowledgeLive(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await partnerService.acknowledgeLiveWelcome(req.user!.userId);
      res.status(200).json(createSuccessResponse(data, 'Live welcome acknowledged', req.traceId));
    } catch (err) {
      next(err);
    }
  },

  async getDashboard(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await partnerService.getDashboard(req.user!.userId);
      res.status(200).json(createSuccessResponse(data, 'Partner dashboard fetched', req.traceId));
    } catch (err) {
      next(err);
    }
  },

  async getEarnings(req: Request, res: Response, next: NextFunction) {
    try {
      const rawPeriod = String(req.query.period || 'TODAY').toUpperCase();
      const period =
        rawPeriod === 'WEEK' || rawPeriod === 'MONTH' ? rawPeriod : 'TODAY';
      const page = Math.max(1, Number(req.query.page || 1));
      const limit = Math.min(50, Math.max(1, Number(req.query.limit || 20)));
      const data = await partnerService.getEarnings(req.user!.userId, period, page, limit);
      res.status(200).json(createSuccessResponse(data, 'Earnings fetched', req.traceId));
    } catch (err) {
      next(err);
    }
  },

  async createWithdrawal(req: Request, res: Response, next: NextFunction) {
    try {
      const headerKey =
        typeof req.headers['idempotency-key'] === 'string'
          ? req.headers['idempotency-key']
          : undefined;
      const data = await partnerService.createWithdrawal(req.user!.userId, req.body, headerKey);
      res.status(201).json(createSuccessResponse(data, 'Withdrawal requested', req.traceId));
    } catch (err) {
      next(err);
    }
  },

  async listWithdrawals(req: Request, res: Response, next: NextFunction) {
    try {
      const page = Math.max(1, Number(req.query.page || 1));
      const limit = Math.min(50, Math.max(1, Number(req.query.limit || 20)));
      const data = await partnerService.listWithdrawals(req.user!.userId, page, limit);
      res.status(200).json(createSuccessResponse(data, 'Withdrawals fetched', req.traceId));
    } catch (err) {
      next(err);
    }
  },

  async getSessionKundli(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await partnerService.getSessionKundli(
        req.user!.userId,
        String(req.params.sessionId)
      );
      res.status(200).json(createSuccessResponse(data, 'Client birth details fetched', req.traceId));
    } catch (err) {
      next(err);
    }
  },

  async listNotifications(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await partnerService.listNotifications(req.user!.userId);
      res.status(200).json(createSuccessResponse(data, 'Notifications fetched', req.traceId));
    } catch (err) {
      next(err);
    }
  },

  async listSupportTickets(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await partnerService.listSupportTickets(req.user!.userId);
      res.status(200).json(createSuccessResponse(data, 'Support tickets fetched', req.traceId));
    } catch (err) {
      next(err);
    }
  },

  async createSupportTicket(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await partnerService.createSupportTicket(req.user!.userId, req.body);
      res.status(201).json(createSuccessResponse(data, 'Support ticket created', req.traceId));
    } catch (err) {
      next(err);
    }
  },

  async issueRtcToken(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await partnerService.issueRtcToken(req.user!.userId, req.body);
      res.status(200).json(createSuccessResponse(data, 'Agora RTC token issued', req.traceId));
    } catch (err) {
      next(err);
    }
  },

  async acceptCallSession(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await partnerService.acceptCallSession(
        req.user!.userId,
        String(req.params.sessionId),
        req.body
      );
      res.status(200).json(createSuccessResponse(data, 'Call accepted and RTC credentials issued', req.traceId));
    } catch (err) {
      next(err);
    }
  },

  async endCallSession(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await partnerService.endCallSession(
        req.user!.userId,
        String(req.params.sessionId),
        req.body
      );
      res.status(200).json(createSuccessResponse(data, 'Call session ended', req.traceId));
    } catch (err) {
      next(err);
    }
  },

  async registerDeviceToken(req: Request, res: Response, next: NextFunction) {
    try {
      const token = String(req.body?.token || req.body?.fcmToken || '').trim();
      if (!token) {
        res.status(400).json({ success: false, message: 'FCM token is required', data: null });
        return;
      }
      await pushNotificationService.registerDeviceToken(req.user!.userId, {
        token,
        deviceType: req.body?.deviceType ? String(req.body.deviceType).toUpperCase() : 'ANDROID',
        appVersion: req.body?.appVersion ? String(req.body.appVersion) : undefined,
      });
      res.status(200).json(createSuccessResponse({ registered: true }, 'Partner device token registered', req.traceId));
    } catch (err) {
      next(err);
    }
  },

  async unregisterDeviceToken(req: Request, res: Response, next: NextFunction) {
    try {
      const rawToken = req.query?.token ?? req.body?.token;
      const token = rawToken ? String(rawToken) : undefined;
      await pushNotificationService.unregisterDeviceToken(req.user!.userId, token);
      res.status(200).json(createSuccessResponse({ unregistered: true }, 'Partner device token removed', req.traceId));
    } catch (err) {
      next(err);
    }
  },
};
