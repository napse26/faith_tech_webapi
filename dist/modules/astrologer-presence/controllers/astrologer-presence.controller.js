"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.astrologerPresenceController = exports.AstrologerPresenceController = void 0;
const api_response_1 = require("../../../common/types/api-response");
const presence_service_1 = require("../services/presence.service");
class AstrologerPresenceController {
    /**
     * 1. POST /api/v1/astrologer/presence/online
     */
    async goOnline(req, res, next) {
        try {
            const result = await presence_service_1.presenceService.goOnline(req.user.userId, {
                deviceId: req.body?.deviceId,
                socketSessionId: req.body?.socketSessionId,
                fallbackSessionId: req.user.sessionId
            });
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Astrologer is now online', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * 2. POST /api/v1/astrologer/presence/offline
     */
    async goOffline(req, res, next) {
        try {
            const result = await presence_service_1.presenceService.goOffline(req.user.userId, {
                deviceId: req.body?.deviceId,
                allDevices: req.body?.allDevices,
                fallbackSessionId: req.user.sessionId
            });
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Astrologer presence updated', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * 3. POST /api/v1/astrologer/presence/heartbeat
     */
    async heartbeat(req, res, next) {
        try {
            const result = await presence_service_1.presenceService.heartbeat(req.user.userId, req.body.deviceId);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Heartbeat recorded successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * 4. PUT /api/v1/astrologer/presence/availability
     */
    async updateAvailability(req, res, next) {
        try {
            const result = await presence_service_1.presenceService.updateAvailability(req.user.userId, {
                isAvailable: req.body.isAvailable,
                deviceId: req.body?.deviceId,
                fallbackSessionId: req.user.sessionId
            });
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Astrologer availability updated successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * 5. PUT /api/v1/astrologer/presence/break
     */
    async startBreak(req, res, next) {
        try {
            const result = await presence_service_1.presenceService.startBreak(req.user.userId, {
                reason: req.body?.reason,
                durationMinutes: req.body?.durationMinutes,
                deviceId: req.body?.deviceId,
                fallbackSessionId: req.user.sessionId
            });
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Astrologer is now on break', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * 6. PUT /api/v1/astrologer/presence/resume
     */
    async resumeAfterBreak(req, res, next) {
        try {
            const result = await presence_service_1.presenceService.resumeAfterBreak(req.user.userId, {
                deviceId: req.body?.deviceId
            });
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Astrologer resumed after break', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * 7. GET /api/v1/astrologer/presence/me
     */
    async getOwnPresence(req, res, next) {
        try {
            const result = await presence_service_1.presenceService.getOwnPresence(req.user.userId);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Astrologer presence retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
}
exports.AstrologerPresenceController = AstrologerPresenceController;
exports.astrologerPresenceController = new AstrologerPresenceController();
