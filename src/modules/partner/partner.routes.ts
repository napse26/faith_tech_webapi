import { Router } from 'express';
import { authenticate, authenticateAstrologer } from '../../common/middleware/auth.middleware';
import { validate } from '../../common/middleware/validate';
import { partnerController } from './partner.controller';
import {
  callActionSchema,
  consultationSettingsSchema,
  createSupportTicketSchema,
  createWithdrawalSchema,
  interviewRescheduleSchema,
  partnerKycBankSchema,
  rtcTokenRequestSchema,
  savePartnerDraftSchema,
} from './partner.schemas';

const mastersRouter = Router();
mastersRouter.get('/', partnerController.getMasters);

const partnerRouter = Router();
partnerRouter.use(authenticate);

// Bootstrap & Application Flow
partnerRouter.get('/bootstrap', partnerController.getBootstrap);
partnerRouter.put(
  '/application/draft',
  validate({ body: savePartnerDraftSchema }),
  partnerController.saveDraft
);
partnerRouter.post('/application/submit', partnerController.submitApplication);
partnerRouter.get('/application/status', partnerController.getApplicationStatus);
partnerRouter.post(
  '/interview/reschedule',
  validate({ body: interviewRescheduleSchema }),
  partnerController.requestInterviewReschedule
);
partnerRouter.post('/interview/complete', partnerController.markInterviewCompleted);

// Post-Interview Consultation Settings (Chat, Audio, Video + Direct Rates)
partnerRouter.get('/consultation-settings', partnerController.getConsultationSettings);
partnerRouter.put(
  '/consultation-settings',
  validate({ body: consultationSettingsSchema }),
  partnerController.updateConsultationSettings
);

// KYC, Bank & Final Verification
partnerRouter.put(
  '/kyc-bank',
  validate({ body: partnerKycBankSchema }),
  partnerController.updateKycAndBank
);
partnerRouter.post('/application/final-submit', partnerController.submitFinalVerification);
partnerRouter.post('/acknowledge-live', partnerController.acknowledgeLive);

// Live Partner Dashboard, Earnings, Withdrawals, Kundli, Notifications & Support (Approved Astrologer Token Required)
partnerRouter.use(authenticateAstrologer);
partnerRouter.get('/dashboard', partnerController.getDashboard);
partnerRouter.get('/earnings', partnerController.getEarnings);
partnerRouter.get('/withdrawals', partnerController.listWithdrawals);
partnerRouter.post(
  '/withdrawals',
  validate({ body: createWithdrawalSchema }),
  partnerController.createWithdrawal
);
partnerRouter.get('/chat/sessions/:sessionId/kundli', partnerController.getSessionKundli);
partnerRouter.get('/notifications', partnerController.listNotifications);
partnerRouter.post(
  '/support-tickets',
  validate({ body: createSupportTicketSchema }),
  partnerController.createSupportTicket
);

// Phase 3: Agora RTC Token & Audio/Video Call Session Controls
partnerRouter.post(
  '/rtc/token',
  validate({ body: rtcTokenRequestSchema }),
  partnerController.issueRtcToken
);
partnerRouter.post(
  '/calls/:sessionId/accept',
  validate({ body: callActionSchema }),
  partnerController.acceptCallSession
);
partnerRouter.post(
  '/calls/:sessionId/end',
  validate({ body: callActionSchema }),
  partnerController.endCallSession
);

export const mastersRoutes = mastersRouter;
export const partnerRoutes = partnerRouter;
