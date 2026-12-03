"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.pricingEventsEmitter = exports.PricingEventsEmitter = exports.PRICING_SOCKET_EVENTS = void 0;
const socket_1 = require("../../../realtime/socket");
const presence_constants_1 = require("../../astrologer-presence/constants/presence.constants");
const logger_1 = require("../../../common/utils/logger");
exports.PRICING_SOCKET_EVENTS = {
    ASTROLOGER_SUBMITTED: 'astrologer:pricing:submitted',
    ASTROLOGER_APPROVED: 'astrologer:pricing:approved',
    ASTROLOGER_REJECTED: 'astrologer:pricing:rejected',
    CUSTOMER_PRICING_UPDATED: 'customer:pricing:updated',
    ADMIN_REQUEST_CREATED: 'admin:pricing:request:created'
};
class PricingEventsEmitter {
    /**
     * Emits when an astrologer submits a new/revised offer price.
     * Sent ONLY to the astrologer's own room and admin monitoring room — NEVER to customers!
     */
    emitPricingSubmitted(params) {
        const io = (0, socket_1.getSocketIO)();
        if (!io)
            return;
        const payload = {
            ...params,
            status: 'PENDING',
            timestamp: new Date().toISOString()
        };
        io.to(presence_constants_1.SOCKET_ROOMS.astrologer(params.astrologerId)).emit(exports.PRICING_SOCKET_EVENTS.ASTROLOGER_SUBMITTED, payload);
        io.to(presence_constants_1.SOCKET_ROOMS.adminPresence).emit(exports.PRICING_SOCKET_EVENTS.ADMIN_REQUEST_CREATED, payload);
        logger_1.logger.debug({ requestId: params.requestId, astrologerId: params.astrologerId }, 'Emitted pricing submitted events');
    }
    /**
     * Emits when an admin approves a pricing request.
     * Notifies astrologer, admins, AND publishes customer-facing pricing update (ONLY for approved pricing!).
     */
    emitPricingApproved(params) {
        const io = (0, socket_1.getSocketIO)();
        if (!io)
            return;
        const nowIso = new Date().toISOString();
        io.to(presence_constants_1.SOCKET_ROOMS.astrologer(params.astrologerId)).emit(exports.PRICING_SOCKET_EVENTS.ASTROLOGER_APPROVED, {
            requestId: params.requestId,
            astrologerId: params.astrologerId,
            serviceType: params.serviceType,
            status: 'APPROVED',
            pricing: params.pricing,
            adminRemarks: params.adminRemarks,
            timestamp: nowIso
        });
        io.to(presence_constants_1.SOCKET_ROOMS.adminPresence).emit(exports.PRICING_SOCKET_EVENTS.ASTROLOGER_APPROVED, {
            requestId: params.requestId,
            astrologerId: params.astrologerId,
            serviceType: params.serviceType,
            status: 'APPROVED',
            timestamp: nowIso
        });
        // Customer-facing broadcast (safe: contains ONLY approved effective pricing)
        this.emitCustomerPricingUpdated(params.astrologerId, params.pricing);
    }
    /**
     * Emits when an admin rejects a pricing request.
     * Notifies ONLY the astrologer and admin room — NEVER broadcasts to customers!
     */
    emitPricingRejected(params) {
        const io = (0, socket_1.getSocketIO)();
        if (!io)
            return;
        const payload = {
            requestId: params.requestId,
            astrologerId: params.astrologerId,
            serviceType: params.serviceType,
            status: 'REJECTED',
            rejectionReason: params.rejectionReason,
            timestamp: new Date().toISOString()
        };
        io.to(presence_constants_1.SOCKET_ROOMS.astrologer(params.astrologerId)).emit(exports.PRICING_SOCKET_EVENTS.ASTROLOGER_REJECTED, payload);
        io.to(presence_constants_1.SOCKET_ROOMS.adminPresence).emit(exports.PRICING_SOCKET_EVENTS.ASTROLOGER_REJECTED, payload);
    }
    /**
     * Publishes approved customer-facing pricing changes (e.g., on approval or offer expiration).
     */
    emitCustomerPricingUpdated(astrologerId, pricing) {
        const io = (0, socket_1.getSocketIO)();
        if (!io)
            return;
        const payload = {
            astrologerId,
            service: pricing,
            timestamp: new Date().toISOString()
        };
        io.to(presence_constants_1.SOCKET_ROOMS.presenceWatch(astrologerId)).emit(exports.PRICING_SOCKET_EVENTS.CUSTOMER_PRICING_UPDATED, payload);
        io.to(presence_constants_1.SOCKET_ROOMS.adminPresence).emit(exports.PRICING_SOCKET_EVENTS.CUSTOMER_PRICING_UPDATED, payload);
    }
}
exports.PricingEventsEmitter = PricingEventsEmitter;
exports.pricingEventsEmitter = new PricingEventsEmitter();
