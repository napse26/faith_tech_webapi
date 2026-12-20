"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminChatRoutes = void 0;
const express_1 = require("express");
const auth_middleware_1 = require("../../common/middleware/auth.middleware");
const chat_service_1 = require("./chat.service");
const api_response_1 = require("../../common/types/api-response");
const router = (0, express_1.Router)();
router.use(auth_middleware_1.authenticateAdmin);
// 1. Search / list chat sessions across platform
router.get('/sessions', async (req, res, next) => {
    try {
        const page = req.query.page ? parseInt(String(req.query.page), 10) : 1;
        const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : 20;
        const status = req.query.status ? String(req.query.status) : undefined;
        const customerUserId = req.query.customerUserId ? parseInt(String(req.query.customerUserId), 10) : undefined;
        const astrologerId = req.query.astrologerId ? parseInt(String(req.query.astrologerId), 10) : undefined;
        const result = await chat_service_1.chatService.adminListSessions({
            page,
            limit,
            status,
            customerUserId,
            astrologerId
        });
        res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Admin chat sessions retrieved successfully', req.traceId));
    }
    catch (error) {
        next(error);
    }
});
// 2. Inspect session timeline, billing intervals & audit events
router.get('/sessions/:sessionId', async (req, res, next) => {
    try {
        const result = await chat_service_1.chatService.adminGetSessionDetails(String(req.params.sessionId));
        res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Admin chat session details retrieved', req.traceId));
    }
    catch (error) {
        next(error);
    }
});
// 3. Audited access to message content (requires ?reason=...)
router.get('/sessions/:sessionId/messages', async (req, res, next) => {
    try {
        const reason = String(req.query.reason || '');
        const result = await chat_service_1.chatService.adminGetSessionMessages(req.user.userId, String(req.params.sessionId), reason);
        res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Audited chat messages retrieved', req.traceId));
    }
    catch (error) {
        next(error);
    }
});
// 4. Force-end active session with final billing reconciliation
router.post('/sessions/:sessionId/end', async (req, res, next) => {
    try {
        const reason = req.body?.reason ? String(req.body.reason) : 'ADMIN_FORCE_ENDED';
        const result = await chat_service_1.chatService.adminForceEndSession(req.user.userId, String(req.params.sessionId), reason);
        res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Chat session force-ended by admin', req.traceId));
    }
    catch (error) {
        next(error);
    }
});
exports.adminChatRoutes = router;
