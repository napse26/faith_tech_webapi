"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.partnerController = void 0;
const partner_service_1 = require("./partner.service");
const push_notification_service_1 = require("../notifications/push-notification.service");
const api_response_1 = require("../../common/types/api-response");
exports.partnerController = {
    async getMasters(req, res, next) {
        try {
            const data = await partner_service_1.partnerService.getMasters();
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Masters fetched', req.traceId));
        }
        catch (err) {
            next(err);
        }
    },
    async getBootstrap(req, res, next) {
        try {
            const data = await partner_service_1.partnerService.getBootstrap(req.user.userId);
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Partner bootstrap fetched', req.traceId));
        }
        catch (err) {
            next(err);
        }
    },
    async saveDraft(req, res, next) {
        try {
            const data = await partner_service_1.partnerService.saveApplicationDraft(req.user.userId, req.body);
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Application draft saved', req.traceId));
        }
        catch (err) {
            next(err);
        }
    },
    async updatePublicProfile(req, res, next) {
        try {
            const data = await partner_service_1.partnerService.updatePublicProfile(req.user.userId, req.body);
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Public profile saved successfully', req.traceId));
        }
        catch (err) {
            next(err);
        }
    },
    async submitApplication(req, res, next) {
        try {
            const data = await partner_service_1.partnerService.submitApplication(req.user.userId);
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Application submitted', req.traceId));
        }
        catch (err) {
            next(err);
        }
    },
    async getApplicationStatus(req, res, next) {
        try {
            const data = await partner_service_1.partnerService.getApplicationStatus(req.user.userId);
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Application status fetched', req.traceId));
        }
        catch (err) {
            next(err);
        }
    },
    async reapplyApplication(req, res, next) {
        try {
            const data = await partner_service_1.partnerService.reapplyApplication(req.user.userId);
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Application reopened for re-application', req.traceId));
        }
        catch (err) {
            next(err);
        }
    },
    async requestInterviewReschedule(req, res, next) {
        try {
            const data = await partner_service_1.partnerService.requestInterviewReschedule(req.user.userId, req.body);
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Reschedule requested', req.traceId));
        }
        catch (err) {
            next(err);
        }
    },
    async markInterviewCompleted(req, res, next) {
        try {
            const data = await partner_service_1.partnerService.markInterviewCompleted(req.user.userId);
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Interview marked completed; evaluation pending', req.traceId));
        }
        catch (err) {
            next(err);
        }
    },
    async getConsultationSettings(req, res, next) {
        try {
            const data = await partner_service_1.partnerService.getConsultationSettings(req.user.userId);
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Consultation settings fetched', req.traceId));
        }
        catch (err) {
            next(err);
        }
    },
    async updateConsultationSettings(req, res, next) {
        try {
            const data = await partner_service_1.partnerService.updateConsultationSettings(req.user.userId, req.body, req.astrologerAuth?.astrologerId);
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Consultation settings updated', req.traceId));
        }
        catch (err) {
            next(err);
        }
    },
    async updateKycAndBank(req, res, next) {
        try {
            const data = await partner_service_1.partnerService.updateKycAndBank(req.user.userId, req.body);
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'KYC & bank details saved', req.traceId));
        }
        catch (err) {
            next(err);
        }
    },
    async uploadCancelledCheque(req, res, next) {
        try {
            const data = await partner_service_1.partnerService.uploadCancelledCheque(req.user.userId, req.body);
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Cancelled cheque copy uploaded successfully', req.traceId));
        }
        catch (err) {
            next(err);
        }
    },
    async submitFinalVerification(req, res, next) {
        try {
            const data = await partner_service_1.partnerService.submitFinalVerification(req.user.userId);
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Submitted for final verification', req.traceId));
        }
        catch (err) {
            next(err);
        }
    },
    async acknowledgeLive(req, res, next) {
        try {
            const data = await partner_service_1.partnerService.acknowledgeLiveWelcome(req.user.userId);
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Live welcome acknowledged', req.traceId));
        }
        catch (err) {
            next(err);
        }
    },
    async getDashboard(req, res, next) {
        try {
            const data = await partner_service_1.partnerService.getDashboard(req.user.userId);
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Partner dashboard fetched', req.traceId));
        }
        catch (err) {
            next(err);
        }
    },
    async getEarnings(req, res, next) {
        try {
            const rawPeriod = String(req.query.period || 'TODAY').toUpperCase();
            const period = rawPeriod === 'WEEK' || rawPeriod === 'MONTH' ? rawPeriod : 'TODAY';
            const page = Math.max(1, Number(req.query.page || 1));
            const limit = Math.min(50, Math.max(1, Number(req.query.limit || 20)));
            const data = await partner_service_1.partnerService.getEarnings(req.user.userId, period, page, limit);
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Earnings fetched', req.traceId));
        }
        catch (err) {
            next(err);
        }
    },
    async createWithdrawal(req, res, next) {
        try {
            const headerKey = typeof req.headers['idempotency-key'] === 'string'
                ? req.headers['idempotency-key']
                : undefined;
            const data = await partner_service_1.partnerService.createWithdrawal(req.user.userId, req.body, headerKey);
            res.status(201).json((0, api_response_1.createSuccessResponse)(data, 'Withdrawal requested', req.traceId));
        }
        catch (err) {
            next(err);
        }
    },
    async listWithdrawals(req, res, next) {
        try {
            const page = Math.max(1, Number(req.query.page || 1));
            const limit = Math.min(50, Math.max(1, Number(req.query.limit || 20)));
            const data = await partner_service_1.partnerService.listWithdrawals(req.user.userId, page, limit);
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Withdrawals fetched', req.traceId));
        }
        catch (err) {
            next(err);
        }
    },
    async getSessionKundli(req, res, next) {
        try {
            const data = await partner_service_1.partnerService.getSessionKundli(req.user.userId, String(req.params.sessionId));
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Client birth details fetched', req.traceId));
        }
        catch (err) {
            next(err);
        }
    },
    async listNotifications(req, res, next) {
        try {
            const data = await partner_service_1.partnerService.listNotifications(req.user.userId);
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Notifications fetched', req.traceId));
        }
        catch (err) {
            next(err);
        }
    },
    async listSupportTickets(req, res, next) {
        try {
            const data = await partner_service_1.partnerService.listSupportTickets(req.user.userId);
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Support tickets fetched', req.traceId));
        }
        catch (err) {
            next(err);
        }
    },
    async createSupportTicket(req, res, next) {
        try {
            const data = await partner_service_1.partnerService.createSupportTicket(req.user.userId, req.body);
            res.status(201).json((0, api_response_1.createSuccessResponse)(data, 'Support ticket created', req.traceId));
        }
        catch (err) {
            next(err);
        }
    },
    async issueRtcToken(req, res, next) {
        try {
            const data = await partner_service_1.partnerService.issueRtcToken(req.user.userId, req.body);
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Agora RTC token issued', req.traceId));
        }
        catch (err) {
            next(err);
        }
    },
    async acceptCallSession(req, res, next) {
        try {
            const data = await partner_service_1.partnerService.acceptCallSession(req.user.userId, String(req.params.sessionId), req.body);
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Call accepted and RTC credentials issued', req.traceId));
        }
        catch (err) {
            next(err);
        }
    },
    async endCallSession(req, res, next) {
        try {
            const data = await partner_service_1.partnerService.endCallSession(req.user.userId, String(req.params.sessionId), req.body);
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Call session ended', req.traceId));
        }
        catch (err) {
            next(err);
        }
    },
    async registerDeviceToken(req, res, next) {
        try {
            const token = String(req.body?.token || req.body?.fcmToken || '').trim();
            if (!token) {
                res.status(400).json({ success: false, message: 'FCM token is required', data: null });
                return;
            }
            await push_notification_service_1.pushNotificationService.registerDeviceToken(req.user.userId, {
                token,
                deviceType: req.body?.deviceType ? String(req.body.deviceType).toUpperCase() : 'ANDROID',
                appVersion: req.body?.appVersion ? String(req.body.appVersion) : undefined,
            });
            res.status(200).json((0, api_response_1.createSuccessResponse)({ registered: true }, 'Partner device token registered', req.traceId));
        }
        catch (err) {
            next(err);
        }
    },
    async unregisterDeviceToken(req, res, next) {
        try {
            const rawToken = req.query?.token ?? req.body?.token;
            const token = rawToken ? String(rawToken) : undefined;
            await push_notification_service_1.pushNotificationService.unregisterDeviceToken(req.user.userId, token);
            res.status(200).json((0, api_response_1.createSuccessResponse)({ unregistered: true }, 'Partner device token removed', req.traceId));
        }
        catch (err) {
            next(err);
        }
    },
};
