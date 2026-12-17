"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminRefundRoutes = void 0;
const express_1 = require("express");
const auth_middleware_1 = require("../../../common/middleware/auth.middleware");
const admin_audit_middleware_1 = require("../../../common/middleware/admin-audit.middleware");
const validate_1 = require("../../../common/middleware/validate");
const refund_controller_1 = require("../controllers/refund.controller");
const refund_validator_1 = require("../validators/refund.validator");
const router = (0, express_1.Router)();
router.use(auth_middleware_1.authenticateAdmin, (0, admin_audit_middleware_1.auditAdminWrites)('refunds'));
// Configuration endpoints (MUST precede /:refundId!)
router.get('/configuration', (0, auth_middleware_1.requirePermission)('refunds.read'), refund_controller_1.refundController.getConfiguration);
router.put('/configuration', (0, auth_middleware_1.requirePermission)('refunds.config.update'), (0, validate_1.validate)({ body: refund_validator_1.updateRefundConfigurationSchema }), refund_controller_1.refundController.updateConfiguration);
router.get('/configuration/history', (0, auth_middleware_1.requirePermission)('refunds.read'), (0, validate_1.validate)({ query: refund_validator_1.configHistoryQuerySchema }), refund_controller_1.refundController.getConfigurationHistory);
// Refund summary (MUST precede /:refundId!)
router.get('/summary', (0, auth_middleware_1.requirePermission)('refunds.read'), refund_controller_1.refundController.getAdminSummary);
// Refund management endpoints
router.get('/', (0, auth_middleware_1.requirePermission)('refunds.read'), (0, validate_1.validate)({ query: refund_validator_1.adminRefundListQuerySchema }), refund_controller_1.refundController.listAdminRefunds);
router.get('/:refundId', (0, auth_middleware_1.requirePermission)('refunds.read'), refund_controller_1.refundController.getAdminRefundDetails);
router.post('/:refundId/approve', (0, auth_middleware_1.requirePermission)('refunds.approve'), (0, validate_1.validate)({ body: refund_validator_1.adminRefundApproveSchema }), refund_controller_1.refundController.approveRefund);
router.post('/:refundId/reject', (0, auth_middleware_1.requirePermission)('refunds.approve'), (0, validate_1.validate)({ body: refund_validator_1.adminRefundRejectSchema }), refund_controller_1.refundController.rejectRefund);
router.post('/:refundId/retry', (0, auth_middleware_1.requirePermission)('refunds.approve'), (0, validate_1.validate)({ body: refund_validator_1.adminRefundRetrySchema }), refund_controller_1.refundController.retryRefund);
router.post('/:refundId/settle', (0, auth_middleware_1.requirePermission)('refunds.approve'), (0, validate_1.validate)({ body: refund_validator_1.adminRefundSettleSchema }), refund_controller_1.refundController.settleRefund);
exports.adminRefundRoutes = router;
