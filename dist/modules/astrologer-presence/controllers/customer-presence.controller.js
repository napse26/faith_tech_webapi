"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.customerPresenceController = exports.CustomerPresenceController = void 0;
const api_response_1 = require("../../../common/types/api-response");
const app_error_1 = require("../../../common/errors/app-error");
const presence_service_1 = require("../services/presence.service");
const presence_constants_1 = require("../constants/presence.constants");
class CustomerPresenceController {
    /**
     * GET /api/v1/astrologers/online
     */
    async getOnlineAstrologers(req, res, next) {
        try {
            const q = req.query;
            const result = await presence_service_1.presenceService.getOnlineAstrologers({
                page: q.page ? Number(q.page) : 1,
                limit: q.limit ? Number(q.limit) : 20,
                sortBy: q.sortBy || 'default',
                minRating: q.minRating !== undefined ? Number(q.minRating) : undefined,
                specializationId: q.specializationId ? Number(q.specializationId) : undefined,
                languageId: q.languageId ? Number(q.languageId) : undefined,
                consultationType: q.consultationType,
                search: q.search
            });
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Online astrologers retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * GET /api/v1/astrologers/:id/presence
     */
    async getSinglePresence(req, res, next) {
        try {
            const rawId = String(req.params.id || '').trim();
            if (!/^\d+$/.test(rawId)) {
                throw new app_error_1.BadRequestError('Invalid astrologer ID', 'INVALID_ASTROLOGER_ID');
            }
            const result = await presence_service_1.presenceService.getSingleAstrologerPresence(BigInt(rawId));
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Astrologer presence retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * GET /api/v1/astrologers/presence/bulk (?ids=1,2,3 or ?astrologerIds=1,2,3)
     * Also supports POST /api/v1/astrologers/presence/bulk ({ astrologerIds: [1, 2, 3] })
     */
    async getBulkPresence(req, res, next) {
        try {
            let rawTokens = [];
            if (Array.isArray(req.body?.astrologerIds)) {
                rawTokens = req.body.astrologerIds.map((v) => String(v));
            }
            else if (Array.isArray(req.query.astrologerIds)) {
                rawTokens = req.query.astrologerIds.flatMap((s) => String(s).split(','));
            }
            else if (typeof req.query.astrologerIds === 'string') {
                rawTokens = req.query.astrologerIds.split(',');
            }
            else if (typeof req.query.ids === 'string') {
                rawTokens = req.query.ids.split(',');
            }
            const parsedIds = [];
            for (const token of rawTokens) {
                const cleaned = token.trim();
                if (/^\d+$/.test(cleaned)) {
                    parsedIds.push(BigInt(cleaned));
                }
            }
            if (parsedIds.length === 0) {
                throw new app_error_1.BadRequestError('Please provide at least one valid astrologer ID via ids or astrologerIds', 'INVALID_ASTROLOGER_IDS');
            }
            if (parsedIds.length > presence_constants_1.PRESENCE_CONFIG.MAX_BULK_IDS) {
                throw new app_error_1.BadRequestError(`Maximum ${presence_constants_1.PRESENCE_CONFIG.MAX_BULK_IDS} astrologer IDs allowed per bulk request`, 'TOO_MANY_IDS');
            }
            const presences = await presence_service_1.presenceService.getBulkAstrologerPresence(parsedIds);
            res.status(200).json((0, api_response_1.createSuccessResponse)({
                presences,
                count: presences.length,
                timestamp: new Date().toISOString()
            }, 'Bulk astrologer presence retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
}
exports.CustomerPresenceController = CustomerPresenceController;
exports.customerPresenceController = new CustomerPresenceController();
