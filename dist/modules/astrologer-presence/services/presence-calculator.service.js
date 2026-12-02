"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.presenceCalculatorService = exports.PresenceCalculatorService = void 0;
/**
 * Pure deterministic presence status calculator.
 *
 * Strict Status Priority Order (cannot produce contradictory states):
 *   1. OFFLINE  - if no valid active device connection exists.
 *   2. ON_BREAK - if an active, unexpired break exists.
 *   3. ON_CHAT  - if an active chat consultation exists.
 *   4. ON_CALL  - if an active voice/call consultation exists.
 *   5. BUSY     - if another active consultation exists (e.g., VIDEO or OTHER).
 *   6. ONLINE   - if connected and availability is enabled.
 *   7. AWAY     - if connected but availability is disabled.
 *
 * Customers can book (canAcceptChat / canAcceptCall) ONLY when effective status is ONLINE.
 * Frontend clients can NEVER directly assign BUSY, ON_CHAT, or ON_CALL.
 */
class PresenceCalculatorService {
    calculate(input) {
        const now = input.now ?? new Date();
        const hasActiveDevice = Boolean(input.hasActiveDevice);
        const connectionStatus = hasActiveDevice ? 'CONNECTED' : 'DISCONNECTED';
        const breakActive = Boolean(input.isOnBreak) &&
            (!input.breakExpiresAt || input.breakExpiresAt.getTime() > now.getTime());
        const hasActiveConsultation = Boolean(input.activeConsultationId);
        const consultationType = (input.activeConsultationType || '').toUpperCase();
        let status;
        // Priority 1: No valid device connection -> OFFLINE
        if (!hasActiveDevice) {
            status = 'OFFLINE';
        }
        // Priority 2: Active break -> ON_BREAK
        else if (breakActive) {
            status = 'ON_BREAK';
        }
        // Priority 3: Active chat consultation -> ON_CHAT
        else if (hasActiveConsultation && consultationType === 'CHAT') {
            status = 'ON_CHAT';
        }
        // Priority 4: Active call/voice consultation -> ON_CALL
        else if (hasActiveConsultation && (consultationType === 'CALL' || consultationType === 'VOICE')) {
            status = 'ON_CALL';
        }
        // Priority 5: Any other active consultation -> BUSY
        else if (hasActiveConsultation) {
            status = 'BUSY';
        }
        // Priority 6: Connected and availability enabled -> ONLINE
        else if (input.isAvailable) {
            status = 'ONLINE';
        }
        // Priority 7: Connected but availability disabled -> AWAY
        else {
            status = 'AWAY';
        }
        const isBusy = status === 'BUSY' || status === 'ON_CHAT' || status === 'ON_CALL';
        const isOnline = status !== 'OFFLINE';
        const canAccept = status === 'ONLINE';
        return {
            status,
            connectionStatus,
            isAvailable: canAccept,
            canAcceptChat: canAccept,
            canAcceptCall: canAccept,
            isOnBreak: status === 'ON_BREAK',
            isBusy,
            isOnline
        };
    }
    /**
     * Computes customer-facing bookability flags from a resolved PresenceStatus.
     */
    getBookabilityFromStatus(status) {
        const canAccept = status === 'ONLINE';
        const isBusy = status === 'BUSY' || status === 'ON_CHAT' || status === 'ON_CALL';
        const isOnline = status !== 'OFFLINE';
        return {
            isAvailable: canAccept,
            canAcceptChat: canAccept,
            canAcceptCall: canAccept,
            isBusy,
            isOnline
        };
    }
}
exports.PresenceCalculatorService = PresenceCalculatorService;
exports.presenceCalculatorService = new PresenceCalculatorService();
