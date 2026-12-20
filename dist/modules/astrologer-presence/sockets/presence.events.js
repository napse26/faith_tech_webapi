"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.presenceEventsEmitter = exports.PresenceEventsEmitter = void 0;
const socket_1 = require("../../../realtime/socket");
const presence_constants_1 = require("../constants/presence.constants");
const logger_1 = require("../../../common/utils/logger");
// Track last broadcast status per astrologer to suppress duplicate unchanged broadcasts
const lastBroadcastStatus = new Map();
class PresenceEventsEmitter {
    /**
     * Emits astrologer:presence:updated to subscribed customers, the astrologer's own room, and admin:presence.
     * Suppresses duplicate emissions when effective status has not changed (unless force=true).
     */
    emitPresenceUpdated(payload, force = false) {
        const key = payload.astrologerId.toString();
        const prev = lastBroadcastStatus.get(key);
        if (!force && prev === payload.status) {
            return false;
        }
        lastBroadcastStatus.set(key, payload.status);
        const io = (0, socket_1.getSocketIO)();
        if (!io)
            return false;
        const isBusy = payload.status === 'BUSY' ||
            payload.status === 'ON_CHAT' ||
            payload.status === 'ON_CALL';
        const isOnline = payload.status === 'ONLINE' || isBusy;
        const eventPayload = {
            ...payload,
            astrologer_id: payload.astrologerId,
            isOnline,
            is_online: isOnline,
            isBusy,
            is_busy: isBusy,
            availability_status: payload.status,
            timestamp: payload.timestamp || new Date().toISOString()
        };
        io.to(presence_constants_1.SOCKET_ROOMS.publicPresence).emit(presence_constants_1.PRESENCE_SOCKET_EVENTS.SERVER_PRESENCE_UPDATED, eventPayload);
        io.to(presence_constants_1.SOCKET_ROOMS.presenceWatch(payload.astrologerId)).emit(presence_constants_1.PRESENCE_SOCKET_EVENTS.SERVER_PRESENCE_UPDATED, eventPayload);
        io.to(presence_constants_1.SOCKET_ROOMS.astrologer(payload.astrologerId)).emit(presence_constants_1.PRESENCE_SOCKET_EVENTS.SERVER_PRESENCE_UPDATED, eventPayload);
        io.to(presence_constants_1.SOCKET_ROOMS.adminPresence).emit(presence_constants_1.PRESENCE_SOCKET_EVENTS.SERVER_PRESENCE_UPDATED, eventPayload);
        logger_1.logger.debug({ astrologerId: payload.astrologerId, status: payload.status, previousStatus: payload.previousStatus }, 'Broadcasted astrologer:presence:updated');
        return true;
    }
    /**
     * Emits astrologer:availability:updated to the astrologer's devices and admin room.
     */
    emitAvailabilityUpdated(params) {
        const io = (0, socket_1.getSocketIO)();
        if (!io)
            return;
        const payload = {
            astrologerId: params.astrologerId,
            isAvailable: params.isAvailable,
            status: params.status,
            canAcceptChat: params.canAcceptChat,
            canAcceptCall: params.canAcceptCall,
            changedBy: params.changedBy,
            timestamp: new Date().toISOString()
        };
        io.to(presence_constants_1.SOCKET_ROOMS.astrologer(params.astrologerId)).emit(presence_constants_1.PRESENCE_SOCKET_EVENTS.SERVER_AVAILABILITY_UPDATED, payload);
        io.to(presence_constants_1.SOCKET_ROOMS.adminPresence).emit(presence_constants_1.PRESENCE_SOCKET_EVENTS.SERVER_AVAILABILITY_UPDATED, payload);
    }
    /**
     * Emits astrologer:consultation:started to subscribed rooms (without leaking private consultation details).
     */
    emitConsultationStarted(params) {
        const io = (0, socket_1.getSocketIO)();
        if (!io)
            return;
        const payload = {
            astrologerId: params.astrologerId,
            astrologer_id: params.astrologerId,
            status: params.status,
            consultationType: params.consultationType,
            isOnline: true,
            is_online: true,
            isBusy: true,
            is_busy: true,
            isAvailable: false,
            canAcceptChat: false,
            canAcceptCall: false,
            timestamp: new Date().toISOString()
        };
        io.to(presence_constants_1.SOCKET_ROOMS.publicPresence).emit(presence_constants_1.PRESENCE_SOCKET_EVENTS.SERVER_CONSULTATION_STARTED, payload);
        io.to(presence_constants_1.SOCKET_ROOMS.presenceWatch(params.astrologerId)).emit(presence_constants_1.PRESENCE_SOCKET_EVENTS.SERVER_CONSULTATION_STARTED, payload);
        io.to(presence_constants_1.SOCKET_ROOMS.astrologer(params.astrologerId)).emit(presence_constants_1.PRESENCE_SOCKET_EVENTS.SERVER_CONSULTATION_STARTED, payload);
        io.to(presence_constants_1.SOCKET_ROOMS.adminPresence).emit(presence_constants_1.PRESENCE_SOCKET_EVENTS.SERVER_CONSULTATION_STARTED, payload);
    }
    /**
     * Emits astrologer:consultation:ended to subscribed rooms with newly calculated status.
     */
    emitConsultationEnded(params) {
        const io = (0, socket_1.getSocketIO)();
        if (!io)
            return;
        const isBusy = params.status === 'BUSY' ||
            params.status === 'ON_CHAT' ||
            params.status === 'ON_CALL';
        const isOnline = params.status === 'ONLINE' || isBusy;
        const payload = {
            astrologerId: params.astrologerId,
            astrologer_id: params.astrologerId,
            status: params.status,
            isOnline,
            is_online: isOnline,
            isBusy,
            is_busy: isBusy,
            isAvailable: params.isAvailable,
            canAcceptChat: params.canAcceptChat,
            canAcceptCall: params.canAcceptCall,
            timestamp: new Date().toISOString()
        };
        io.to(presence_constants_1.SOCKET_ROOMS.publicPresence).emit(presence_constants_1.PRESENCE_SOCKET_EVENTS.SERVER_CONSULTATION_ENDED, payload);
        io.to(presence_constants_1.SOCKET_ROOMS.presenceWatch(params.astrologerId)).emit(presence_constants_1.PRESENCE_SOCKET_EVENTS.SERVER_CONSULTATION_ENDED, payload);
        io.to(presence_constants_1.SOCKET_ROOMS.astrologer(params.astrologerId)).emit(presence_constants_1.PRESENCE_SOCKET_EVENTS.SERVER_CONSULTATION_ENDED, payload);
        io.to(presence_constants_1.SOCKET_ROOMS.adminPresence).emit(presence_constants_1.PRESENCE_SOCKET_EVENTS.SERVER_CONSULTATION_ENDED, payload);
    }
    /**
     * Emits astrologer:presence:reconnected to the astrologer's devices.
     */
    emitReconnected(params) {
        const io = (0, socket_1.getSocketIO)();
        if (!io)
            return;
        io.to(presence_constants_1.SOCKET_ROOMS.astrologer(params.astrologerId)).emit(presence_constants_1.PRESENCE_SOCKET_EVENTS.SERVER_PRESENCE_RECONNECTED, {
            astrologerId: params.astrologerId,
            status: params.status,
            connectedDeviceCount: params.connectedDeviceCount,
            timestamp: new Date().toISOString()
        });
    }
    /**
     * Sends a presence snapshot directly to a specific socket after subscription.
     */
    emitSnapshotToSocket(socketId, snapshots) {
        const io = (0, socket_1.getSocketIO)();
        if (!io)
            return;
        io.to(socketId).emit(presence_constants_1.PRESENCE_SOCKET_EVENTS.SERVER_PRESENCE_SNAPSHOT, {
            astrologers: snapshots,
            timestamp: new Date().toISOString()
        });
    }
    /**
     * Clears cached broadcast status (useful in tests or reconciliation).
     */
    resetBroadcastCache(astrologerId) {
        if (astrologerId !== undefined) {
            lastBroadcastStatus.delete(astrologerId.toString());
        }
        else {
            lastBroadcastStatus.clear();
        }
    }
}
exports.PresenceEventsEmitter = PresenceEventsEmitter;
exports.presenceEventsEmitter = new PresenceEventsEmitter();
