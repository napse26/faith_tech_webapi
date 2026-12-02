"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminPresenceController = exports.AdminPresenceController = void 0;
const api_response_1 = require("../../../common/types/api-response");
const app_error_1 = require("../../../common/errors/app-error");
const presence_service_1 = require("../services/presence.service");
class AdminPresenceController {
    /**
     * GET /api/v1/admin/astrologers/presence
     */
    async listLivePresences(req, res, next) {
        try {
            const q = req.query;
            const result = await presence_service_1.presenceService.getAdminPresenceList({
                status: q.status,
                search: q.search,
                page: q.page ? Number(q.page) : 1,
                limit: q.limit ? Number(q.limit) : 20
            });
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Admin astrologer presence list retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * GET /api/v1/admin/astrologers/presence/analytics
     */
    async getAnalytics(req, res, next) {
        try {
            const result = await presence_service_1.presenceService.getAdminAnalytics();
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Astrologer presence analytics retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * GET /api/v1/admin/astrologers/:id/presence/history
     */
    async getHistory(req, res, next) {
        try {
            const rawId = String(req.params.id || '').trim();
            if (!/^\d+$/.test(rawId)) {
                throw new app_error_1.BadRequestError('Invalid astrologer ID', 'INVALID_ASTROLOGER_ID');
            }
            const q = req.query;
            const result = await presence_service_1.presenceService.getAdminPresenceHistory(BigInt(rawId), {
                page: q.page ? Number(q.page) : 1,
                limit: q.limit ? Number(q.limit) : 20,
                from: q.from,
                to: q.to
            });
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Astrologer presence history retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * PUT /api/v1/admin/astrologers/:id/presence/availability
     */
    async overrideAvailability(req, res, next) {
        try {
            const rawId = String(req.params.id || '').trim();
            if (!/^\d+$/.test(rawId)) {
                throw new app_error_1.BadRequestError('Invalid astrologer ID', 'INVALID_ASTROLOGER_ID');
            }
            const result = await presence_service_1.presenceService.adminOverrideAvailability({
                astrologerId: BigInt(rawId),
                adminUserId: req.user.userId,
                isAvailable: req.body.isAvailable,
                reason: req.body.reason,
                forceOffline: req.body.forceOffline
            });
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Admin availability override applied successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
}
exports.AdminPresenceController = AdminPresenceController;
exports.adminPresenceController = new AdminPresenceController();
