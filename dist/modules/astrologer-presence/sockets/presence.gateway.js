"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerPresenceSocketHandlers = registerPresenceSocketHandlers;
const logger_1 = require("../../../common/utils/logger");
const presence_constants_1 = require("../constants/presence.constants");
const presence_service_1 = require("../services/presence.service");
const presence_events_1 = require("./presence.events");
// Short reconnect grace timers per astrologer so brief transport drops never flicker Online <-> Offline
const pendingDisconnectTimers = new Map();
const DISCONNECT_GRACE_MS = 6000;
/**
 * Registers all real-time presence Socket.IO rooms and event handlers on an authenticated socket.
 */
function registerPresenceSocketHandlers(socket) {
    const userId = socket.userId;
    const astrologerId = socket.astrologerId;
    const adminPermissions = socket.adminPermissions || [];
    const canMonitorPresence = adminPermissions.includes('presence.read') ||
        adminPermissions.includes('presence.override');
    // 1. Join standard rooms (including public presence broadcast room so customer apps auto-update live)
    socket.join(presence_constants_1.SOCKET_ROOMS.publicPresence);
    if (userId) {
        socket.join(presence_constants_1.SOCKET_ROOMS.customer(userId));
    }
    if (canMonitorPresence) {
        socket.join(presence_constants_1.SOCKET_ROOMS.adminPresence);
        logger_1.logger.debug({ socketId: socket.id, userId: userId?.toString() }, 'Admin socket joined admin:presence room');
    }
    // 2. If authenticated approved astrologer connects with deviceId, cancel any pending disconnect grace & register live device session
    if (astrologerId && socket.astrologerApproved && userId) {
        const deviceId = socket.deviceId || `socket:${socket.id}`;
        socket.deviceId = deviceId;
        socket.join(presence_constants_1.SOCKET_ROOMS.astrologer(astrologerId));
        const graceKey = `${astrologerId.toString()}:${deviceId}`;
        const existingTimer = pendingDisconnectTimers.get(graceKey);
        if (existingTimer) {
            clearTimeout(existingTimer);
            pendingDisconnectTimers.delete(graceKey);
        }
        presence_service_1.presenceService
            .handleSocketConnected({
            astrologerId,
            userId,
            deviceId,
            socketSessionId: socket.id
        })
            .catch((err) => {
            logger_1.logger.error({ err: err?.message, astrologerId: astrologerId.toString(), socketId: socket.id }, 'Failed to register astrologer socket connection in presence service');
        });
    }
    // =========================================================================
    // ASTROLOGER CLIENT -> SERVER EVENTS (Identity strictly derived from JWT)
    // =========================================================================
    socket.on(presence_constants_1.PRESENCE_SOCKET_EVENTS.CLIENT_AVAILABILITY_CHANGED, async (payload) => {
        try {
            if (!socket.userId || !socket.astrologerId || !socket.astrologerApproved) {
                socket.emit(presence_constants_1.PRESENCE_SOCKET_EVENTS.SERVER_PRESENCE_ERROR, {
                    code: 'FORBIDDEN',
                    message: 'Only approved astrologers can change availability',
                    timestamp: new Date().toISOString()
                });
                return;
            }
            if (typeof payload?.isAvailable !== 'boolean') {
                socket.emit(presence_constants_1.PRESENCE_SOCKET_EVENTS.SERVER_PRESENCE_ERROR, {
                    code: 'VALIDATION_ERROR',
                    message: 'isAvailable must be a boolean',
                    timestamp: new Date().toISOString()
                });
                return;
            }
            const updated = await presence_service_1.presenceService.updateAvailability(socket.userId, {
                isAvailable: payload.isAvailable,
                deviceId: socket.deviceId
            });
            socket.emit(presence_constants_1.PRESENCE_SOCKET_EVENTS.SERVER_AVAILABILITY_UPDATED, {
                ...updated,
                timestamp: new Date().toISOString()
            });
        }
        catch (err) {
            socket.emit(presence_constants_1.PRESENCE_SOCKET_EVENTS.SERVER_PRESENCE_ERROR, {
                code: err?.code || 'AVAILABILITY_UPDATE_FAILED',
                message: err?.message || 'Failed to update availability',
                timestamp: new Date().toISOString()
            });
        }
    });
    socket.on(presence_constants_1.PRESENCE_SOCKET_EVENTS.CLIENT_HEARTBEAT, async (payload) => {
        try {
            if (!socket.userId || !socket.astrologerId || !socket.astrologerApproved) {
                socket.emit(presence_constants_1.PRESENCE_SOCKET_EVENTS.SERVER_PRESENCE_ERROR, {
                    code: 'FORBIDDEN',
                    message: 'Only approved astrologers can send presence heartbeats',
                    timestamp: new Date().toISOString()
                });
                return;
            }
            const deviceId = (payload?.deviceId || socket.deviceId || '').trim();
            if (!deviceId) {
                socket.emit(presence_constants_1.PRESENCE_SOCKET_EVENTS.SERVER_PRESENCE_ERROR, {
                    code: 'VALIDATION_ERROR',
                    message: 'deviceId is required for heartbeat',
                    timestamp: new Date().toISOString()
                });
                return;
            }
            await presence_service_1.presenceService.heartbeat(socket.userId, deviceId, socket.id);
        }
        catch (err) {
            socket.emit(presence_constants_1.PRESENCE_SOCKET_EVENTS.SERVER_PRESENCE_ERROR, {
                code: err?.code || 'HEARTBEAT_FAILED',
                message: err?.message || 'Heartbeat rejected',
                timestamp: new Date().toISOString()
            });
        }
    });
    socket.on(presence_constants_1.PRESENCE_SOCKET_EVENTS.CLIENT_BREAK_START, async (payload) => {
        try {
            if (!socket.userId || !socket.astrologerId || !socket.astrologerApproved) {
                socket.emit(presence_constants_1.PRESENCE_SOCKET_EVENTS.SERVER_PRESENCE_ERROR, {
                    code: 'FORBIDDEN',
                    message: 'Only approved astrologers can start a break',
                    timestamp: new Date().toISOString()
                });
                return;
            }
            const updated = await presence_service_1.presenceService.startBreak(socket.userId, {
                reason: payload?.reason || 'Personal break',
                durationMinutes: payload?.durationMinutes,
                deviceId: socket.deviceId
            });
            socket.emit(presence_constants_1.PRESENCE_SOCKET_EVENTS.SERVER_AVAILABILITY_UPDATED, {
                ...updated,
                timestamp: new Date().toISOString()
            });
        }
        catch (err) {
            socket.emit(presence_constants_1.PRESENCE_SOCKET_EVENTS.SERVER_PRESENCE_ERROR, {
                code: err?.code || 'BREAK_START_FAILED',
                message: err?.message || 'Unable to start break',
                timestamp: new Date().toISOString()
            });
        }
    });
    socket.on(presence_constants_1.PRESENCE_SOCKET_EVENTS.CLIENT_BREAK_END, async (payload) => {
        try {
            if (!socket.userId || !socket.astrologerId || !socket.astrologerApproved) {
                socket.emit(presence_constants_1.PRESENCE_SOCKET_EVENTS.SERVER_PRESENCE_ERROR, {
                    code: 'FORBIDDEN',
                    message: 'Only approved astrologers can end a break',
                    timestamp: new Date().toISOString()
                });
                return;
            }
            const updated = await presence_service_1.presenceService.resumeAfterBreak(socket.userId, {
                deviceId: payload?.deviceId || socket.deviceId
            });
            socket.emit(presence_constants_1.PRESENCE_SOCKET_EVENTS.SERVER_AVAILABILITY_UPDATED, {
                ...updated,
                timestamp: new Date().toISOString()
            });
        }
        catch (err) {
            socket.emit(presence_constants_1.PRESENCE_SOCKET_EVENTS.SERVER_PRESENCE_ERROR, {
                code: err?.code || 'BREAK_END_FAILED',
                message: err?.message || 'Unable to resume after break',
                timestamp: new Date().toISOString()
            });
        }
    });
    // =========================================================================
    // CUSTOMER CLIENT -> SERVER PRESENCE SUBSCRIPTIONS
    // =========================================================================
    socket.on(presence_constants_1.PRESENCE_SOCKET_EVENTS.CLIENT_SUBSCRIBE, async (payload) => {
        try {
            const rawIds = Array.isArray(payload?.astrologerIds) ? payload.astrologerIds : [];
            if (rawIds.length === 0) {
                socket.emit(presence_constants_1.PRESENCE_SOCKET_EVENTS.SERVER_PRESENCE_SNAPSHOT, {
                    astrologers: [],
                    timestamp: new Date().toISOString()
                });
                return;
            }
            const parsedIds = [];
            for (const raw of rawIds.slice(0, presence_constants_1.PRESENCE_CONFIG.MAX_SUBSCRIBE_IDS)) {
                const str = String(raw).trim();
                if (/^\d+$/.test(str)) {
                    parsedIds.push(BigInt(str));
                }
            }
            if (parsedIds.length === 0) {
                socket.emit(presence_constants_1.PRESENCE_SOCKET_EVENTS.SERVER_PRESENCE_SNAPSHOT, {
                    astrologers: [],
                    timestamp: new Date().toISOString()
                });
                return;
            }
            // Only subscribe to APPROVED astrologers (prevents unauthorized/draft room subscription)
            const snapshots = await presence_service_1.presenceService.getBulkAstrologerPresence(parsedIds);
            for (const snap of snapshots) {
                socket.join(presence_constants_1.SOCKET_ROOMS.presenceWatch(snap.astrologerId));
            }
            presence_events_1.presenceEventsEmitter.emitSnapshotToSocket(socket.id, snapshots);
        }
        catch (err) {
            logger_1.logger.warn({ err: err?.message, socketId: socket.id }, 'customer:presence:subscribe failed');
            socket.emit(presence_constants_1.PRESENCE_SOCKET_EVENTS.SERVER_PRESENCE_ERROR, {
                code: 'SUBSCRIBE_FAILED',
                message: 'Failed to subscribe to astrologer presence updates',
                timestamp: new Date().toISOString()
            });
        }
    });
    socket.on(presence_constants_1.PRESENCE_SOCKET_EVENTS.CLIENT_UNSUBSCRIBE, (payload) => {
        const rawIds = Array.isArray(payload?.astrologerIds) ? payload.astrologerIds : [];
        for (const raw of rawIds.slice(0, presence_constants_1.PRESENCE_CONFIG.MAX_SUBSCRIBE_IDS)) {
            const str = String(raw).trim();
            if (/^\d+$/.test(str)) {
                socket.leave(presence_constants_1.SOCKET_ROOMS.presenceWatch(str));
            }
        }
    });
    // =========================================================================
    // DISCONNECT HANDLER (Multi-device aware with 6s reconnect grace window)
    // =========================================================================
    socket.on('disconnect', (reason) => {
        if (socket.astrologerId && socket.astrologerApproved) {
            const astroId = socket.astrologerId;
            const devId = socket.deviceId || `socket:${socket.id}`;
            const sockId = socket.id;
            const graceKey = `${astroId.toString()}:${devId}`;
            const prevTimer = pendingDisconnectTimers.get(graceKey);
            if (prevTimer)
                clearTimeout(prevTimer);
            const timer = setTimeout(() => {
                pendingDisconnectTimers.delete(graceKey);
                presence_service_1.presenceService
                    .handleSocketDisconnected({
                    astrologerId: astroId,
                    deviceId: devId,
                    socketSessionId: sockId,
                    reason
                })
                    .catch((err) => {
                    logger_1.logger.error({ err: err?.message, astrologerId: astroId.toString(), socketId: sockId }, 'Error handling astrologer socket disconnect');
                });
            }, DISCONNECT_GRACE_MS);
            timer.unref();
            pendingDisconnectTimers.set(graceKey, timer);
        }
    });
}
