"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminPresenceRoutes = void 0;
const express_1 = require("express");
const auth_middleware_1 = require("../../../common/middleware/auth.middleware");
const admin_audit_middleware_1 = require("../../../common/middleware/admin-audit.middleware");
const validate_1 = require("../../../common/middleware/validate");
const admin_presence_controller_1 = require("../controllers/admin-presence.controller");
const presence_validator_1 = require("../validators/presence.validator");
const router = (0, express_1.Router)();
// Admin RBAC protection
router.use(auth_middleware_1.authenticateAdmin, (0, admin_audit_middleware_1.auditAdminWrites)('astrologers'));
router.get('/presence', (0, auth_middleware_1.requirePermission)('presence.read'), (0, validate_1.validate)({ query: presence_validator_1.adminPresenceQuerySchema }), admin_presence_controller_1.adminPresenceController.listLivePresences);
router.get('/presence/analytics', (0, auth_middleware_1.requirePermission)('presence.read'), admin_presence_controller_1.adminPresenceController.getAnalytics);
router.get('/:id(\\d+)/presence/history', (0, auth_middleware_1.requirePermission)('presence.read'), (0, validate_1.validate)({ query: presence_validator_1.adminPresenceHistoryQuerySchema }), admin_presence_controller_1.adminPresenceController.getHistory);
router.put('/:id(\\d+)/presence/availability', (0, auth_middleware_1.requirePermission)('presence.override'), (0, validate_1.validate)({ body: presence_validator_1.adminOverrideAvailabilitySchema }), admin_presence_controller_1.adminPresenceController.overrideAvailability);
exports.adminPresenceRoutes = router;
