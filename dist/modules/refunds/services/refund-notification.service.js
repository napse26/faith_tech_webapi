"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.refundNotificationService = exports.RefundNotificationService = exports.REFUND_NOTIFICATION_EVENTS = void 0;
const socket_1 = require("../../../realtime/socket");
const presence_constants_1 = require("../../astrologer-presence/constants/presence.constants");
const logger_1 = require("../../../common/utils/logger");
const push_notification_service_1 = require("../../notifications/push-notification.service");
exports.REFUND_NOTIFICATION_EVENTS = {
    SUBMITTED: 'refund:submitted',
    APPROVED: 'refund:approved',
    PROCESSING: 'refund:processing',
    WALLET_CREDITED: 'refund:wallet_credited',
    BANK_SUCCESS: 'refund:bank_success',
    FAILED: 'refund:failed',
    REJECTED: 'refund:rejected',
    PARTIAL_SETTLEMENT_PENDING: 'refund:partial_settlement_pending'
};
class RefundNotificationService {
    notifyCustomer(params) {
        const io = (0, socket_1.getSocketIO)();
        const payload = {
            refundId: params.refundId,
            bookingId: params.bookingId,
            refundMethod: params.refundMethod,
            status: params.status,
            amount: params.amount,
            processedAmount: params.processedAmount ?? 0,
            remainingAmount: params.remainingAmount ?? 0,
            currency: params.currency || 'INR',
            message: params.message,
            reason: params.reason ?? null,
            timestamp: new Date().toISOString()
        };
        logger_1.logger.info({ customerId: params.customerId.toString(), event: params.event, refundId: params.refundId, status: params.status }, 'Dispatching refund status notification');
        void push_notification_service_1.pushNotificationService.sendToUser(BigInt(params.customerId), {
            title: 'Refund Status Update',
            body: params.message,
            channelId: 'alerts',
            data: {
                type: 'REFUND_UPDATE',
                refundId: params.refundId,
                bookingId: params.bookingId,
                status: params.status,
            },
        });
        if (!io)
            return;
        io.to(`user:${params.customerId.toString()}`).emit(params.event, payload);
        io.to(presence_constants_1.SOCKET_ROOMS.customer(params.customerId)).emit(params.event, payload);
        io.to(presence_constants_1.SOCKET_ROOMS.adminPresence).emit(params.event, {
            ...payload,
            customerId: Number(params.customerId)
        });
    }
}
exports.RefundNotificationService = RefundNotificationService;
exports.refundNotificationService = new RefundNotificationService();
