"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.refundCalculationService = exports.RefundCalculationService = void 0;
const client_1 = require("@prisma/client");
/**
 * Centralized, pure Decimal-based Refund Calculation Engine.
 *
 * Guarantees:
 * - Preserves existing cancellation rules (within cutoffHours => 25% late penalty; outside => 0% penalty; unpaid => 0 refund).
 * - Evaluates BANK_ACCOUNT and WALLET refund methods against live DB refund configuration.
 * - Minimum/maximum limits NEVER silently reduce or discard a customer's legitimate refund entitlement.
 * - Explicitly applies configured maximum handling policy: ADMIN_REVIEW (default), SPLIT_REFUND, or REJECT_METHOD.
 */
class RefundCalculationService {
    /**
     * Evaluates a single refund method against dynamic configuration limits & maximum policy.
     */
    evaluateMethod(params) {
        const eligibleDec = new client_1.Prisma.Decimal(params.eligibleRefundAmount).toDecimalPlaces(2, client_1.Prisma.Decimal.ROUND_HALF_UP);
        const minDec = new client_1.Prisma.Decimal(params.minimumAmount).toDecimalPlaces(2);
        const maxDec = new client_1.Prisma.Decimal(params.maximumAmount).toDecimalPlaces(2);
        const label = params.method === 'BANK_ACCOUNT' ? 'bank' : 'wallet';
        if (!params.enabled) {
            return {
                method: params.method,
                eligible: false,
                minimumAmount: Number(minDec.toFixed(2)),
                maximumAmount: Number(maxDec.toFixed(2)),
                reasonCode: 'METHOD_DISABLED',
                message: `${params.method === 'BANK_ACCOUNT' ? 'Bank account' : 'Wallet'} refunds are currently disabled.`
            };
        }
        if (eligibleDec.lte(0)) {
            return {
                method: params.method,
                eligible: false,
                minimumAmount: Number(minDec.toFixed(2)),
                maximumAmount: Number(maxDec.toFixed(2)),
                refundAmount: 0,
                reasonCode: 'NO_REFUNDABLE_AMOUNT',
                message: 'No refundable amount is applicable for this cancellation.'
            };
        }
        if (eligibleDec.lt(minDec)) {
            return {
                method: params.method,
                eligible: false,
                minimumAmount: Number(minDec.toFixed(2)),
                maximumAmount: Number(maxDec.toFixed(2)),
                reasonCode: 'BELOW_MINIMUM_REFUND_AMOUNT',
                message: `Refund amount is below the minimum ${label} refund limit.`
            };
        }
        // Within [min, max] -> fully eligible for standard processing
        if (eligibleDec.lte(maxDec)) {
            const amountNum = Number(eligibleDec.toFixed(2));
            return {
                method: params.method,
                eligible: true,
                minimumAmount: Number(minDec.toFixed(2)),
                maximumAmount: Number(maxDec.toFixed(2)),
                refundAmount: amountNum,
                immediateAmount: amountNum,
                remainingAmount: 0,
                requiresAdminReview: false,
                isSplitRefund: false,
                processingMode: params.processingMode,
                estimatedDays: params.estimatedDays
            };
        }
        // Above maximum -> NEVER silently discard excess; apply configured maximumPolicy!
        if (params.maximumPolicy === 'REJECT_METHOD') {
            return {
                method: params.method,
                eligible: false,
                minimumAmount: Number(minDec.toFixed(2)),
                maximumAmount: Number(maxDec.toFixed(2)),
                reasonCode: 'EXCEEDS_MAXIMUM_REFUND_AMOUNT',
                message: `Refund amount exceeds the maximum automated ${label} refund limit of ${maxDec.toFixed(2)}.`
            };
        }
        if (params.maximumPolicy === 'SPLIT_REFUND') {
            const immediate = maxDec;
            const remaining = eligibleDec.minus(maxDec).toDecimalPlaces(2, client_1.Prisma.Decimal.ROUND_HALF_UP);
            return {
                method: params.method,
                eligible: true,
                minimumAmount: Number(minDec.toFixed(2)),
                maximumAmount: Number(maxDec.toFixed(2)),
                refundAmount: Number(eligibleDec.toFixed(2)),
                immediateAmount: Number(immediate.toFixed(2)),
                remainingAmount: Number(remaining.toFixed(2)),
                requiresAdminReview: false,
                isSplitRefund: true,
                processingMode: params.processingMode,
                estimatedDays: params.estimatedDays,
                reasonCode: 'SPLIT_REFUND_APPLICABLE',
                message: `Up to ${immediate.toFixed(2)} will be processed immediately and the remaining ${remaining.toFixed(2)} will be queued for settlement.`
            };
        }
        // Default: ADMIN_REVIEW — preserves 100% of customer entitlement for authorized admin approval
        return {
            method: params.method,
            eligible: true,
            minimumAmount: Number(minDec.toFixed(2)),
            maximumAmount: Number(maxDec.toFixed(2)),
            refundAmount: Number(eligibleDec.toFixed(2)),
            immediateAmount: 0,
            remainingAmount: Number(eligibleDec.toFixed(2)),
            requiresAdminReview: true,
            isSplitRefund: false,
            processingMode: 'MANUAL_ADMIN_REVIEW',
            estimatedDays: params.estimatedDays,
            reasonCode: 'REQUIRES_ADMIN_REVIEW',
            message: `Refund amount exceeds the automated ${label} limit (${maxDec.toFixed(2)}) and will be routed for admin approval without losing any refund entitlement.`
        };
    }
    /**
     * Computes full booking cancellation & refund eligibility calculation.
     */
    calculateBookingRefund(input, config) {
        const now = input.now || new Date();
        const isUnpaid = input.bookingStatus === 'PENDING_PAYMENT';
        const paidDec = isUnpaid
            ? new client_1.Prisma.Decimal(0)
            : new client_1.Prisma.Decimal(Math.max(0, input.paidAmount)).toDecimalPlaces(2);
        const hoursUntilSlot = input.slotDateTime
            ? Number(((input.slotDateTime.getTime() - now.getTime()) / (1000 * 60 * 60)).toFixed(2))
            : null;
        let penaltyPct = 0;
        let cancellationFeeDec = new client_1.Prisma.Decimal(0);
        let eligibleRefundDec = paidDec;
        if (!isUnpaid && paidDec.gt(0) && hoursUntilSlot !== null && hoursUntilSlot < input.cutoffHours) {
            penaltyPct = 25;
            cancellationFeeDec = paidDec.mul(0.25).toDecimalPlaces(2, client_1.Prisma.Decimal.ROUND_HALF_UP);
            eligibleRefundDec = paidDec.minus(cancellationFeeDec).toDecimalPlaces(2, client_1.Prisma.Decimal.ROUND_HALF_UP);
        }
        const eligibleNum = Number(eligibleRefundDec.toFixed(2));
        const bankOption = this.evaluateMethod({
            method: 'BANK_ACCOUNT',
            eligibleRefundAmount: eligibleNum,
            enabled: config.bankRefund.enabled,
            minimumAmount: config.bankRefund.minimumAmount,
            maximumAmount: config.bankRefund.maximumAmount,
            maximumPolicy: config.bankRefund.maximumPolicy,
            processingMode: config.bankRefund.processingMode,
            estimatedDays: config.bankRefund.processingDays
        });
        const walletOption = this.evaluateMethod({
            method: 'WALLET',
            eligibleRefundAmount: eligibleNum,
            enabled: config.walletRefund.enabled,
            minimumAmount: config.walletRefund.minimumAmount,
            maximumAmount: config.walletRefund.maximumAmount,
            maximumPolicy: config.walletRefund.maximumPolicy,
            processingMode: config.walletRefund.processingMode
        });
        return {
            bookingId: input.bookingId,
            bookingNumber: input.bookingNumber,
            bookingStatus: input.bookingStatus,
            paidAmount: Number(paidDec.toFixed(2)),
            cancellationFee: Number(cancellationFeeDec.toFixed(2)),
            cancellationPenaltyPercentage: penaltyPct,
            eligibleRefundAmount: eligibleNum,
            hoursUntilSlot,
            cutoffHours: input.cutoffHours,
            currency: input.currency || config.currency || 'INR',
            refundOptions: [bankOption, walletOption]
        };
    }
}
exports.RefundCalculationService = RefundCalculationService;
exports.refundCalculationService = new RefundCalculationService();
