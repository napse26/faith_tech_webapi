"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.partnerRoutes = exports.mastersRoutes = void 0;
const express_1 = require("express");
const auth_middleware_1 = require("../../common/middleware/auth.middleware");
const validate_1 = require("../../common/middleware/validate");
const partner_controller_1 = require("./partner.controller");
const partner_schemas_1 = require("./partner.schemas");
const mastersRouter = (0, express_1.Router)();
mastersRouter.get('/', partner_controller_1.partnerController.getMasters);
const partnerRouter = (0, express_1.Router)();
// Pre-approval & authenticated astrologer routes (allows DRAFT..SELECTED, REJECTED, SUSPENDED; blocks BLOCKED/DELETED)
partnerRouter.use(auth_middleware_1.authenticateAstrologer);
// Bootstrap & Application Flow
partnerRouter.get('/bootstrap', partner_controller_1.partnerController.getBootstrap);
partnerRouter.put('/application/draft', (0, validate_1.validate)({ body: partner_schemas_1.savePartnerDraftSchema }), partner_controller_1.partnerController.saveDraft);
partnerRouter.post('/application/submit', partner_controller_1.partnerController.submitApplication);
partnerRouter.get('/application/status', partner_controller_1.partnerController.getApplicationStatus);
partnerRouter.post('/application/reapply', partner_controller_1.partnerController.reapplyApplication);
partnerRouter.post('/interview/reschedule', (0, validate_1.validate)({ body: partner_schemas_1.interviewRescheduleSchema }), partner_controller_1.partnerController.requestInterviewReschedule);
partnerRouter.post('/interview/complete', partner_controller_1.partnerController.markInterviewCompleted);
// Post-Interview & Post-Selection Public Profile + Consultation Settings (Chat, Audio, Video + Direct Rates)
partnerRouter.put('/profile', (0, validate_1.validate)({ body: partner_schemas_1.updatePartnerPublicProfileSchema }), partner_controller_1.partnerController.updatePublicProfile);
partnerRouter.get('/consultation-settings', partner_controller_1.partnerController.getConsultationSettings);
partnerRouter.put('/consultation-settings', (0, validate_1.validate)({ body: partner_schemas_1.consultationSettingsSchema }), partner_controller_1.partnerController.updateConsultationSettings);
// KYC, Bank & Final Verification
partnerRouter.put('/kyc-bank', (0, validate_1.validate)({ body: partner_schemas_1.partnerKycBankSchema }), partner_controller_1.partnerController.updateKycAndBank);
partnerRouter.post('/kyc-bank/cancelled-cheque', (0, validate_1.validate)({ body: partner_schemas_1.uploadCancelledChequeSchema }), partner_controller_1.partnerController.uploadCancelledCheque);
partnerRouter.post('/application/final-submit', partner_controller_1.partnerController.submitFinalVerification);
partnerRouter.post('/acknowledge-live', partner_controller_1.partnerController.acknowledgeLive);
partnerRouter.get('/notifications', partner_controller_1.partnerController.listNotifications);
partnerRouter.get('/support-tickets', partner_controller_1.partnerController.listSupportTickets);
partnerRouter.post('/support-tickets', (0, validate_1.validate)({ body: partner_schemas_1.createSupportTicketSchema }), partner_controller_1.partnerController.createSupportTicket);
// Live Partner Dashboard, Earnings, Withdrawals, Kundli & Calls (Strictly requires SELECTED/APPROVED + ACTIVE)
partnerRouter.use(auth_middleware_1.requireSelectedAstrologer);
partnerRouter.get('/dashboard', partner_controller_1.partnerController.getDashboard);
partnerRouter.get('/earnings', partner_controller_1.partnerController.getEarnings);
partnerRouter.get('/withdrawals', partner_controller_1.partnerController.listWithdrawals);
partnerRouter.post('/withdrawals', (0, validate_1.validate)({ body: partner_schemas_1.createWithdrawalSchema }), partner_controller_1.partnerController.createWithdrawal);
partnerRouter.get('/chat/sessions/:sessionId/kundli', partner_controller_1.partnerController.getSessionKundli);
// Phase 3: Agora RTC Token & Audio/Video Call Session Controls
partnerRouter.post('/rtc/token', (0, validate_1.validate)({ body: partner_schemas_1.rtcTokenRequestSchema }), partner_controller_1.partnerController.issueRtcToken);
partnerRouter.post('/calls/:sessionId/accept', (0, validate_1.validate)({ body: partner_schemas_1.callActionSchema }), partner_controller_1.partnerController.acceptCallSession);
partnerRouter.post('/calls/:sessionId/end', (0, validate_1.validate)({ body: partner_schemas_1.callActionSchema }), partner_controller_1.partnerController.endCallSession);
// Push Notification Device Token Registration
partnerRouter.post('/devices/token', partner_controller_1.partnerController.registerDeviceToken);
partnerRouter.delete('/devices/token', partner_controller_1.partnerController.unregisterDeviceToken);
exports.mastersRoutes = mastersRouter;
exports.partnerRoutes = partnerRouter;
