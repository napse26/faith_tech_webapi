"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminNotificationsRoutes = void 0;
const express_1 = require("express");
const zod_1 = require("zod");
const database_1 = require("../../config/database");
const auth_middleware_1 = require("../../common/middleware/auth.middleware");
const admin_audit_middleware_1 = require("../../common/middleware/admin-audit.middleware");
const validate_1 = require("../../common/middleware/validate");
const api_response_1 = require("../../common/types/api-response");
const push_notification_service_1 = require("./push-notification.service");
const broadcastSchema = zod_1.z.object({
    title: zod_1.z.string().trim().min(2).max(120),
    body: zod_1.z.string().trim().min(2).max(500),
    audience: zod_1.z.enum(['ALL_CUSTOMERS', 'ALL_ASTROLOGERS', 'ALL_USERS']).default('ALL_CUSTOMERS'),
    deepLink: zod_1.z.string().trim().max(200).optional(),
});
const router = (0, express_1.Router)();
router.use(auth_middleware_1.authenticateAdmin, (0, admin_audit_middleware_1.auditAdminWrites)('notifications'));
router.get('/broadcasts', (0, auth_middleware_1.requirePermission)('notifications.read'), async (req, res, next) => {
    try {
        const logs = await database_1.prisma.admin_audit_logs.findMany({
            where: { module: 'notifications', action: 'notifications.broadcast_sent' },
            orderBy: { created_at: 'desc' },
            take: 30,
        });
        const items = logs.map((l) => {
            const after = (l.after_json ?? {});
            return {
                id: l.audit_id,
                title: String(after.title ?? ''),
                body: String(after.body ?? ''),
                audience: String(after.audience ?? 'ALL_CUSTOMERS'),
                sentCount: Number(after.sent ?? 0),
                failedCount: Number(after.failed ?? 0),
                sentBy: l.actor_identifier ?? 'Admin',
                createdAt: l.created_at.toISOString(),
            };
        });
        res.status(200).json((0, api_response_1.createSuccessResponse)({
            fcmConfigured: push_notification_service_1.pushNotificationService.isConfigured(),
            items,
        }, 'Broadcast history retrieved', req.traceId));
    }
    catch (error) {
        next(error);
    }
});
router.post('/broadcasts', (0, auth_middleware_1.requirePermission)('notifications.send'), (0, validate_1.validate)({ body: broadcastSchema }), async (req, res, next) => {
    try {
        const { title, body, audience, deepLink } = req.body;
        let targetUserIds = [];
        if (audience === 'ALL_ASTROLOGERS') {
            const astros = await database_1.prisma.astrologers.findMany({
                where: { onboarding_status: 'LIVE' },
                select: { user_id: true },
            });
            targetUserIds = astros.map((a) => a.user_id);
        }
        else if (audience === 'ALL_CUSTOMERS') {
            const custs = await database_1.prisma.users.findMany({
                where: {
                    status: 'ACTIVE',
                    admin_details: { is: null },
                    astrologers_astrologers_user_idTousers: { is: null },
                },
                select: { user_id: true },
            });
            targetUserIds = custs.map((c) => c.user_id);
        }
        else {
            const all = await database_1.prisma.users.findMany({
                where: { status: 'ACTIVE', admin_details: { is: null } },
                select: { user_id: true },
            });
            targetUserIds = all.map((u) => u.user_id);
        }
        const result = await push_notification_service_1.pushNotificationService.sendToUsers(targetUserIds, {
            title,
            body,
            channelId: 'alerts',
            priority: 'normal',
            data: {
                type: 'ADMIN_BROADCAST',
                ...(deepLink ? { deepLink } : {}),
            },
        });
        res.status(200).json((0, api_response_1.createSuccessResponse)({
            title,
            body,
            audience,
            targetedUsers: targetUserIds.length,
            ...result,
        }, 'Broadcast dispatched', req.traceId));
    }
    catch (error) {
        next(error);
    }
});
exports.adminNotificationsRoutes = router;
