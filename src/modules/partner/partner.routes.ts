import { Router } from 'express';
import {
  authenticateAstrologer,
  requireSelectedAstrologer,
} from '../../common/middleware/auth.middleware';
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
  updatePartnerPublicProfileSchema,
  uploadCancelledChequeSchema,
} from './partner.schemas';

const mastersRouter = Router();
mastersRouter.get('/', partnerController.getMasters);

const partnerRouter = Router();
// Pre-approval & authenticated astrologer routes (allows DRAFT..SELECTED, REJECTED, SUSPENDED; blocks BLOCKED/DELETED)
partnerRouter.use(authenticateAstrologer);

// Bootstrap & Application Flow
partnerRouter.get('/bootstrap', partnerController.getBootstrap);
partnerRouter.put(
  '/application/draft',
  validate({ body: savePartnerDraftSchema }),
  partnerController.saveDraft
);
partnerRouter.post('/application/submit', partnerController.submitApplication);
partnerRouter.get('/application/status', partnerController.getApplicationStatus);
partnerRouter.post('/application/reapply', partnerController.reapplyApplication);
partnerRouter.post(
  '/interview/reschedule',
  validate({ body: interviewRescheduleSchema }),
  partnerController.requestInterviewReschedule
);
partnerRouter.post('/interview/complete', partnerController.markInterviewCompleted);

// Post-Interview & Post-Selection Public Profile + Consultation Settings (Chat, Audio, Video + Direct Rates)
partnerRouter.put(
  '/profile',
  validate({ body: updatePartnerPublicProfileSchema }),
  partnerController.updatePublicProfile
);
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
partnerRouter.post(
  '/kyc-bank/cancelled-cheque',
  validate({ body: uploadCancelledChequeSchema }),
  partnerController.uploadCancelledCheque
);
partnerRouter.post('/application/final-submit', partnerController.submitFinalVerification);
partnerRouter.post('/acknowledge-live', partnerController.acknowledgeLive);
partnerRouter.get('/notifications', partnerController.listNotifications);
partnerRouter.get('/support-tickets', partnerController.listSupportTickets);
partnerRouter.post(
  '/support-tickets',
  validate({ body: createSupportTicketSchema }),
  partnerController.createSupportTicket
);

// Live Partner Dashboard, Earnings, Withdrawals, Kundli & Calls (Strictly requires SELECTED/APPROVED + ACTIVE)
partnerRouter.use(requireSelectedAstrologer);
partnerRouter.get('/dashboard', partnerController.getDashboard);
partnerRouter.get('/earnings', partnerController.getEarnings);
partnerRouter.get('/withdrawals', partnerController.listWithdrawals);
partnerRouter.post(
  '/withdrawals',
  validate({ body: createWithdrawalSchema }),
  partnerController.createWithdrawal
);
partnerRouter.get('/chat/sessions/:sessionId/kundli', partnerController.getSessionKundli);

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

// Push Notification Device Token Registration
partnerRouter.post('/devices/token', partnerController.registerDeviceToken);
partnerRouter.delete('/devices/token', partnerController.unregisterDeviceToken);

export const mastersRoutes = mastersRouter;
export const partnerRoutes = partnerRouter;
