"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.refundService = exports.RefundService = void 0;
const client_1 = require("@prisma/client");
const database_1 = require("../../../config/database");
const app_error_1 = require("../../../common/errors/app-error");
const wallet_service_1 = require("../../wallet/wallet.service");
const refund_config_service_1 = require("./refund-config.service");
const refund_calculation_service_1 = require("./refund-calculation.service");
const payment_gateway_refund_service_1 = require("./payment-gateway-refund.service");
const refund_notification_service_1 = require("./refund-notification.service");
class RefundService {
    /**
     * Resolves slot DateTime from a pooja booking (matching existing pooja.service.ts policy).
     */
    resolveSlotDateTime(booking) {
        if (booking.pooja_slots) {
            return new Date(`${booking.pooja_slots.slot_date.toISOString().split('T')[0]}T${booking.pooja_slots.start_time}`);
        }
        if (booking.scheduled_date) {
            const timePart = booking.scheduled_time?.slice(0, 5) || '10:00';
            return new Date(`${booking.scheduled_date.toISOString().split('T')[0]}T${timePart}`);
        }
        return new Date(Date.now() + 48 * 3600 * 1000);
    }
    /**
     * Resolves original payment reference for a booking from payment_transactions or pooja_booking_audit.
     */
    async resolveOriginalPaymentForBooking(booking, tx) {
        const db = tx || database_1.prisma;
        // 1. Look up payment_transactions by gateway_order_id = booking_number or booking_id
        const paymentTxn = await db.payment_transactions.findFirst({
            where: {
                user_id: booking.user_id,
                payment_status: { in: ['SUCCESS', 'CAPTURED', 'PAID'] },
                OR: [
                    { gateway_order_id: booking.booking_number },
                    { gateway_order_id: booking.booking_id }
                ]
            },
            orderBy: { created_on: 'desc' }
        });
        if (paymentTxn) {
            return {
                paymentId: paymentTxn.gateway_payment_id || paymentTxn.gateway_order_id || String(paymentTxn.payment_transaction_id),
                paymentTransactionId: paymentTxn.payment_transaction_id
            };
        }
        // 2. Fallback: look up confirmation audit entry metadata.transactionId
        const audit = await db.pooja_booking_audit.findFirst({
            where: {
                booking_id: booking.booking_id,
                to_status: 'CONFIRMED'
            },
            orderBy: { created_at: 'desc' }
        });
        const meta = audit?.metadata;
        if (meta?.transactionId) {
            return {
                paymentId: String(meta.transactionId),
                paymentTransactionId: null
            };
        }
        return {
            paymentId: `PAY_${booking.booking_number}`,
            paymentTransactionId: null
        };
    }
    // =========================================================================
    // 5. CUSTOMER REFUND ELIGIBILITY API
    // =========================================================================
    /**
     * GET /api/v1/refunds/eligibility/:bookingId
     */
    async getRefundEligibility(userId, bookingId) {
        const booking = await database_1.prisma.pooja_bookings.findUnique({
            where: { booking_id: bookingId },
            include: {
                poojas: true,
                pooja_slots: true
            }
        });
        if (!booking) {
            throw new app_error_1.NotFoundError('Booking not found', 'BOOKING_NOT_FOUND');
        }
        if (booking.user_id !== userId) {
            throw new app_error_1.ForbiddenError('Unauthorized access to booking', 'FORBIDDEN');
        }
        const config = await refund_config_service_1.refundConfigService.getActiveConfiguration();
        const priceObj = booking.price_snapshot;
        const paidAmount = Number(priceObj?.totalPrice ?? 0);
        const cutoffHours = booking.poojas.cancellation_cutoff_hours ?? 24;
        const slotDateTime = this.resolveSlotDateTime(booking);
        return refund_calculation_service_1.refundCalculationService.calculateBookingRefund({
            bookingId: booking.booking_id,
            bookingNumber: booking.booking_number,
            bookingStatus: booking.status,
            paidAmount,
            cutoffHours,
            slotDateTime,
            currency: config.currency || 'INR'
        }, config);
    }
    // =========================================================================
    // 6, 7, 8, 9. CUSTOMER CANCELLATION & REFUND EXECUTION
    // =========================================================================
    /**
     * POST /api/v1/bookings/:bookingId/cancel & enhanced POST /api/v1/pooja-bookings/:bookingId/cancel
     *
     * Transactional guarantees:
     * - Row-level FOR UPDATE lock on `pooja_bookings` prevents concurrent double cancellations or duplicate refunds.
     * - Never trusts any frontend-provided refund amount.
     * - Enforces configured min/max limits and maximum handling policy (ADMIN_REVIEW / SPLIT_REFUND / REJECT_METHOD).
     * - Credits WALLET idempotently via `walletService.credit` with `BOOKING_REFUND` ledger journal.
     * - Submits BANK_ACCOUNT refunds to payment gateway original source and tracks `PROCESSING` status.
     */
    async cancelBookingWithRefund(userId, bookingId, dto) {
        const cancellationReason = (dto.cancellationReason || dto.reason || '').trim();
        if (cancellationReason.length < 3) {
            throw new app_error_1.BadRequestError('Cancellation reason must be at least 3 characters', 'INVALID_REASON');
        }
        // Idempotency check if caller retried with same idempotencyKey
        if (dto.idempotencyKey) {
            const existingByIdem = await database_1.prisma.booking_refund_requests.findUnique({
                where: { idempotency_key: dto.idempotencyKey }
            });
            if (existingByIdem && existingByIdem.customer_id === userId) {
                return {
                    bookingId,
                    status: 'CANCELLED',
                    duplicate: true,
                    refund: this.formatRefundSummary(existingByIdem),
                    message: 'Cancellation and refund already processed for this idempotency key'
                };
            }
        }
        const config = await refund_config_service_1.refundConfigService.getActiveConfiguration();
        const now = new Date();
        // 1. Atomic transaction: lock booking, validate eligibility, cancel booking, reopen slot, create refund request
        const txResult = await database_1.prisma.$transaction(async (tx) => {
            // Exclusive row lock prevents concurrent double cancellation
            await tx.$queryRaw `SELECT booking_id FROM pooja_bookings WHERE booking_id = ${bookingId}::uuid FOR UPDATE`;
            const booking = await tx.pooja_bookings.findUnique({
                where: { booking_id: bookingId },
                include: { poojas: true, pooja_slots: true }
            });
            if (!booking) {
                throw new app_error_1.NotFoundError('Booking not found', 'BOOKING_NOT_FOUND');
            }
            if (booking.user_id !== userId) {
                throw new app_error_1.ForbiddenError('Unauthorized access to booking', 'FORBIDDEN');
            }
            if (booking.status === 'CANCELLED' || booking.status === 'COMPLETED' || booking.status === 'REFUNDED') {
                throw new app_error_1.ConflictError(`Booking cannot be cancelled because it is already in status ${booking.status}`, 'BOOKING_ALREADY_FINALIZED');
            }
            // Check no active refund already exists for this booking
            const existingRefund = await tx.booking_refund_requests.findFirst({
                where: {
                    booking_id: bookingId,
                    status: { notIn: ['REJECTED', 'CANCELLED'] }
                }
            });
            if (existingRefund) {
                throw new app_error_1.ConflictError('A refund request already exists for this booking', 'DUPLICATE_REFUND_REQUEST');
            }
            const priceObj = booking.price_snapshot;
            const paidAmount = Number(priceObj?.totalPrice ?? 0);
            const cutoffHours = booking.poojas.cancellation_cutoff_hours ?? 24;
            const slotDateTime = this.resolveSlotDateTime(booking);
            const calculation = refund_calculation_service_1.refundCalculationService.calculateBookingRefund({
                bookingId: booking.booking_id,
                bookingNumber: booking.booking_number,
                bookingStatus: booking.status,
                paidAmount,
                cutoffHours,
                slotDateTime,
                currency: config.currency || 'INR',
                now
            }, config);
            // Determine selected refund method & validate limits when eligibleRefundAmount > 0
            let selectedMethod = dto.refundMethod || null;
            let selectedOption = null;
            if (calculation.eligibleRefundAmount > 0) {
                if (!selectedMethod) {
                    // Backward compatibility: if legacy caller didn't pass refundMethod, pick first eligible method (preferring WALLET)
                    const walletOpt = calculation.refundOptions.find((o) => o.method === 'WALLET' && o.eligible);
                    const bankOpt = calculation.refundOptions.find((o) => o.method === 'BANK_ACCOUNT' && o.eligible);
                    if (walletOpt) {
                        selectedMethod = 'WALLET';
                    }
                    else if (bankOpt) {
                        selectedMethod = 'BANK_ACCOUNT';
                    }
                    else {
                        throw new app_error_1.BadRequestError('No eligible refund method is available for this refund amount under current policy.', 'NO_ELIGIBLE_REFUND_METHOD');
                    }
                }
                selectedOption = calculation.refundOptions.find((o) => o.method === selectedMethod) || null;
                if (!selectedOption || !selectedOption.eligible) {
                    throw new app_error_1.BadRequestError(selectedOption?.message || `Selected refund method ${selectedMethod} is not eligible`, selectedOption?.reasonCode || 'REFUND_METHOD_NOT_ELIGIBLE');
                }
            }
            // Reopen slot capacity if booked against a slot
            if (booking.slot_id) {
                const currentSlot = await tx.pooja_slots.findUnique({
                    where: { slot_id: booking.slot_id }
                });
                if (currentSlot) {
                    const newBookedCount = Math.max(0, (currentSlot.booked_count ?? 1) - 1);
                    await tx.pooja_slots.update({
                        where: { slot_id: booking.slot_id },
                        data: { booked_count: newBookedCount, status: 'AVAILABLE' }
                    });
                }
            }
            // Update booking to CANCELLED
            await tx.pooja_bookings.update({
                where: { booking_id: bookingId },
                data: {
                    status: 'CANCELLED',
                    cancellation_reason: cancellationReason,
                    cancellation_fee: calculation.cancellationFee,
                    refund_amount: calculation.eligibleRefundAmount,
                    refund_status: calculation.eligibleRefundAmount > 0 ? 'PENDING' : 'NONE',
                    updated_at: now
                }
            });
            await tx.pooja_booking_audit.create({
                data: {
                    booking_id: bookingId,
                    from_status: booking.status,
                    to_status: 'CANCELLED',
                    actor_id: userId,
                    actor_role: 'CUSTOMER',
                    reason: cancellationReason,
                    metadata: {
                        paidAmount: calculation.paidAmount,
                        cancellationFee: calculation.cancellationFee,
                        eligibleRefundAmount: calculation.eligibleRefundAmount,
                        refundMethod: selectedMethod
                    }
                }
            });
            // Unpaid booking (eligibleRefundAmount === 0) -> no refund request created
            if (calculation.eligibleRefundAmount <= 0 || !selectedMethod || !selectedOption) {
                return {
                    booking,
                    calculation,
                    selectedOption: null,
                    refundRequest: null
                };
            }
            // Resolve original payment reference
            const paymentRef = await this.resolveOriginalPaymentForBooking(booking, tx);
            const idempotencyKey = dto.idempotencyKey || `booking_refund:${booking.booking_id}:${selectedMethod}`;
            const refundRequest = await tx.booking_refund_requests.create({
                data: {
                    customer_id: userId,
                    booking_id: booking.booking_id,
                    booking_type: 'POOJA_BOOKING',
                    payment_id: paymentRef.paymentId,
                    payment_transaction_id: paymentRef.paymentTransactionId,
                    refund_method: selectedMethod,
                    requested_amount: new client_1.Prisma.Decimal(calculation.eligibleRefundAmount),
                    eligible_refund_amount: new client_1.Prisma.Decimal(calculation.eligibleRefundAmount),
                    processed_amount: new client_1.Prisma.Decimal(0),
                    remaining_amount: new client_1.Prisma.Decimal(calculation.eligibleRefundAmount),
                    currency: calculation.currency,
                    status: 'PENDING',
                    refund_reason: cancellationReason,
                    calculation_snapshot: {
                        ...calculation,
                        selectedOption,
                        configId: config.id
                    },
                    idempotency_key: idempotencyKey
                }
            });
            await tx.refund_audit_logs.create({
                data: {
                    refund_request_id: refundRequest.id,
                    previous_status: null,
                    new_status: 'PENDING',
                    action: 'CREATED',
                    actor_user_id: userId,
                    actor_role: 'CUSTOMER',
                    amount: refundRequest.eligible_refund_amount,
                    reference_id: paymentRef.paymentId,
                    remarks: cancellationReason,
                    metadata: {
                        refundMethod: selectedMethod,
                        requiresAdminReview: selectedOption.requiresAdminReview,
                        isSplitRefund: selectedOption.isSplitRefund
                    }
                }
            });
            return {
                booking,
                calculation,
                selectedOption,
                refundRequest
            };
        });
        // If unpaid / zero refund, return immediately
        if (!txResult.refundRequest || !txResult.selectedOption) {
            return {
                bookingId,
                bookingNumber: txResult.booking.booking_number,
                status: 'CANCELLED',
                paidAmount: txResult.calculation.paidAmount,
                cancellationFee: txResult.calculation.cancellationFee,
                eligibleRefundAmount: 0,
                refundStatus: 'NONE',
                refund: null,
                message: 'Booking cancelled successfully. No payment refund was applicable.'
            };
        }
        const reqRow = txResult.refundRequest;
        const opt = txResult.selectedOption;
        // Notify submitted
        refund_notification_service_1.refundNotificationService.notifyCustomer({
            customerId: userId,
            event: refund_notification_service_1.REFUND_NOTIFICATION_EVENTS.SUBMITTED,
            refundId: reqRow.id,
            bookingId,
            refundMethod: reqRow.refund_method,
            status: 'PENDING',
            amount: Number(reqRow.eligible_refund_amount),
            remainingAmount: Number(reqRow.eligible_refund_amount),
            currency: reqRow.currency,
            message: 'Your refund request has been submitted.'
        });
        // 2. If requiresAdminReview (exceeded max limit with ADMIN_REVIEW policy), keep PENDING for admin approval
        if (opt.requiresAdminReview) {
            return {
                bookingId,
                bookingNumber: txResult.booking.booking_number,
                status: 'CANCELLED',
                paidAmount: txResult.calculation.paidAmount,
                cancellationFee: txResult.calculation.cancellationFee,
                eligibleRefundAmount: Number(reqRow.eligible_refund_amount),
                refundStatus: 'PENDING',
                refund: this.formatRefundSummary(reqRow),
                message: 'Booking cancelled. Your full refund exceeds automated limits and has been queued for admin approval.'
            };
        }
        // 3. Execute automated refund (full immediate amount, or immediate split tranche if SPLIT_REFUND)
        const amountToProcessNow = opt.immediateAmount ?? Number(reqRow.eligible_refund_amount);
        const updatedRefund = await this.executeRefundDisbursement({
            refundId: reqRow.id,
            amountToProcess: amountToProcessNow,
            actorUserId: userId,
            actorRole: 'SYSTEM'
        });
        return {
            bookingId,
            bookingNumber: txResult.booking.booking_number,
            status: updatedRefund.status === 'SUCCESS' ? 'REFUNDED' : 'CANCELLED',
            paidAmount: txResult.calculation.paidAmount,
            cancellationFee: txResult.calculation.cancellationFee,
            eligibleRefundAmount: Number(updatedRefund.eligible_refund_amount),
            processedAmount: Number(updatedRefund.processed_amount),
            remainingAmount: Number(updatedRefund.remaining_amount),
            refundStatus: updatedRefund.status,
            refund: this.formatRefundSummary(updatedRefund),
            message: updatedRefund.status === 'SUCCESS'
                ? 'Booking cancelled and refund credited successfully.'
                : updatedRefund.status === 'PARTIALLY_SUCCESS'
                    ? 'Booking cancelled. Initial refund tranche processed; remaining balance is awaiting settlement.'
                    : updatedRefund.status === 'PROCESSING'
                        ? 'Booking cancelled and bank refund submitted to payment gateway.'
                        : 'Booking cancelled. Refund could not be processed immediately and has been queued for review/retry.'
        };
    }
    /**
     * Executes WALLET or BANK_ACCOUNT disbursement for a refund request with strict idempotency & cap enforcement.
     */
    async executeRefundDisbursement(params) {
        const reqRow = await database_1.prisma.booking_refund_requests.findUnique({
            where: { id: params.refundId }
        });
        if (!reqRow) {
            throw new app_error_1.NotFoundError('Refund request not found', 'REFUND_NOT_FOUND');
        }
        const eligibleDec = new client_1.Prisma.Decimal(reqRow.eligible_refund_amount);
        const alreadyProcessedDec = new client_1.Prisma.Decimal(reqRow.processed_amount);
        const maxRemainingDec = eligibleDec.minus(alreadyProcessedDec);
        const toProcessDec = new client_1.Prisma.Decimal(params.amountToProcess).toDecimalPlaces(2);
        if (toProcessDec.lte(0)) {
            throw new app_error_1.BadRequestError('Refund disbursement amount must be positive', 'INVALID_AMOUNT');
        }
        if (toProcessDec.gt(maxRemainingDec)) {
            throw new app_error_1.BadRequestError(`Disbursement amount (${toProcessDec.toFixed(2)}) exceeds remaining refund entitlement (${maxRemainingDec.toFixed(2)})`, 'EXCEEDS_ELIGIBLE_ENTITLEMENT');
        }
        const method = params.methodOverride || reqRow.refund_method;
        const now = new Date();
        // --- WALLET REFUND PATH ---
        if (method === 'WALLET') {
            const creditIdemKey = `wallet_booking_refund:${reqRow.id}:${alreadyProcessedDec.toFixed(2)}:${toProcessDec.toFixed(2)}`;
            const walletCredit = await wallet_service_1.walletService.credit({
                userId: reqRow.customer_id,
                amount: Number(toProcessDec.toFixed(2)),
                transactionType: 'BOOKING_REFUND',
                referenceNo: `BRFND_${reqRow.booking_id.slice(0, 8)}_${Date.now()}`,
                referenceType: 'BOOKING_REFUND',
                referenceId: reqRow.booking_id,
                idempotencyKey: creditIdemKey,
                targetAccountType: 'REFUND',
                remarks: params.remarks ||
                    `Booking refund for booking ${reqRow.booking_id} (Payment ref: ${reqRow.payment_id || 'N/A'}, Refund ID: ${reqRow.id})`
            });
            const newProcessed = alreadyProcessedDec.plus(toProcessDec).toDecimalPlaces(2);
            const newRemaining = eligibleDec.minus(newProcessed).toDecimalPlaces(2);
            const nextStatus = newRemaining.lte(0) ? 'SUCCESS' : 'PARTIALLY_SUCCESS';
            const updated = await database_1.prisma.$transaction(async (tx) => {
                const saved = await tx.booking_refund_requests.update({
                    where: { id: reqRow.id },
                    data: {
                        refund_method: method,
                        processed_amount: newProcessed,
                        remaining_amount: newRemaining,
                        status: nextStatus,
                        wallet_transaction_id: BigInt(walletCredit.transactionId),
                        processed_at: now,
                        failure_reason: null,
                        updated_at: now
                    }
                });
                await tx.pooja_bookings.updateMany({
                    where: { booking_id: reqRow.booking_id },
                    data: {
                        status: nextStatus === 'SUCCESS' ? 'REFUNDED' : 'CANCELLED',
                        refund_status: nextStatus,
                        updated_at: now
                    }
                });
                await tx.refund_audit_logs.create({
                    data: {
                        refund_request_id: reqRow.id,
                        previous_status: reqRow.status,
                        new_status: nextStatus,
                        action: nextStatus === 'SUCCESS' ? 'WALLET_CREDITED' : 'PARTIALLY_SETTLED',
                        actor_user_id: params.actorUserId ?? null,
                        actor_role: params.actorRole,
                        amount: toProcessDec,
                        reference_id: String(walletCredit.transactionId),
                        remarks: params.remarks || `Credited ₹${toProcessDec.toFixed(2)} to customer wallet`,
                        metadata: { walletTransactionId: walletCredit.transactionId, duplicate: walletCredit.duplicate }
                    }
                });
                return saved;
            });
            refund_notification_service_1.refundNotificationService.notifyCustomer({
                customerId: updated.customer_id,
                event: nextStatus === 'SUCCESS'
                    ? refund_notification_service_1.REFUND_NOTIFICATION_EVENTS.WALLET_CREDITED
                    : refund_notification_service_1.REFUND_NOTIFICATION_EVENTS.PARTIAL_SETTLEMENT_PENDING,
                refundId: updated.id,
                bookingId: updated.booking_id,
                refundMethod: 'WALLET',
                status: nextStatus,
                amount: Number(updated.eligible_refund_amount),
                processedAmount: Number(updated.processed_amount),
                remainingAmount: Number(updated.remaining_amount),
                currency: updated.currency,
                message: nextStatus === 'SUCCESS'
                    ? `₹${toProcessDec.toFixed(2)} has been credited to your wallet.`
                    : `₹${toProcessDec.toFixed(2)} credited to your wallet; remaining ₹${newRemaining.toFixed(2)} is awaiting settlement.`
            });
            return updated;
        }
        // --- BANK ACCOUNT REFUND PATH (Original Payment Source via Gateway) ---
        const gwIdemKey = `gw_refund:${reqRow.id}:attempt_${reqRow.retry_count + 1}:${toProcessDec.toFixed(2)}`;
        const gwResult = await payment_gateway_refund_service_1.paymentGatewayRefundService.submitRefundToOriginalSource({
            paymentId: reqRow.payment_id || '',
            amount: Number(toProcessDec.toFixed(2)),
            currency: reqRow.currency,
            idempotencyKey: gwIdemKey,
            bookingId: reqRow.booking_id,
            reason: reqRow.refund_reason || undefined
        });
        if (gwResult.submitted && gwResult.gatewayRefundId) {
            const updated = await database_1.prisma.$transaction(async (tx) => {
                const saved = await tx.booking_refund_requests.update({
                    where: { id: reqRow.id },
                    data: {
                        status: 'PROCESSING',
                        payment_gateway_refund_id: gwResult.gatewayRefundId,
                        failure_reason: null,
                        updated_at: now
                    }
                });
                await tx.pooja_bookings.updateMany({
                    where: { booking_id: reqRow.booking_id },
                    data: { refund_status: 'PROCESSING', updated_at: now }
                });
                await tx.refund_audit_logs.create({
                    data: {
                        refund_request_id: reqRow.id,
                        previous_status: reqRow.status,
                        new_status: 'PROCESSING',
                        action: 'GATEWAY_SUBMITTED',
                        actor_user_id: params.actorUserId ?? null,
                        actor_role: params.actorRole,
                        amount: toProcessDec,
                        reference_id: gwResult.gatewayRefundId,
                        remarks: `Submitted ₹${toProcessDec.toFixed(2)} bank refund to ${gwResult.provider}`,
                        metadata: {
                            provider: gwResult.provider,
                            pendingTrancheAmount: Number(toProcessDec.toFixed(2))
                        }
                    }
                });
                return saved;
            });
            refund_notification_service_1.refundNotificationService.notifyCustomer({
                customerId: updated.customer_id,
                event: refund_notification_service_1.REFUND_NOTIFICATION_EVENTS.PROCESSING,
                refundId: updated.id,
                bookingId: updated.booking_id,
                refundMethod: 'BANK_ACCOUNT',
                status: 'PROCESSING',
                amount: Number(updated.eligible_refund_amount),
                processedAmount: Number(updated.processed_amount),
                remainingAmount: Number(updated.remaining_amount),
                currency: updated.currency,
                message: `Bank refund of ₹${toProcessDec.toFixed(2)} has been initiated to your original payment source.`
            });
            return updated;
        }
        // Gateway submission failed -> preserve full entitlement, mark FAILED (retryable by admin!)
        const failed = await database_1.prisma.$transaction(async (tx) => {
            const saved = await tx.booking_refund_requests.update({
                where: { id: reqRow.id },
                data: {
                    status: 'FAILED',
                    failure_reason: gwResult.failureReason || 'Payment gateway refund initiation failed',
                    updated_at: now
                }
            });
            await tx.pooja_bookings.updateMany({
                where: { booking_id: reqRow.booking_id },
                data: { refund_status: 'FAILED', updated_at: now }
            });
            await tx.refund_audit_logs.create({
                data: {
                    refund_request_id: reqRow.id,
                    previous_status: reqRow.status,
                    new_status: 'FAILED',
                    action: 'GATEWAY_FAILED',
                    actor_user_id: params.actorUserId ?? null,
                    actor_role: params.actorRole,
                    amount: toProcessDec,
                    remarks: gwResult.failureReason || 'Gateway refund submission failed'
                }
            });
            return saved;
        });
        refund_notification_service_1.refundNotificationService.notifyCustomer({
            customerId: failed.customer_id,
            event: refund_notification_service_1.REFUND_NOTIFICATION_EVENTS.FAILED,
            refundId: failed.id,
            bookingId: failed.booking_id,
            refundMethod: 'BANK_ACCOUNT',
            status: 'FAILED',
            amount: Number(failed.eligible_refund_amount),
            processedAmount: Number(failed.processed_amount),
            remainingAmount: Number(failed.remaining_amount),
            currency: failed.currency,
            message: 'Your bank refund could not be completed. Your refund entitlement is preserved and our team will retry or assist.',
            reason: failed.failure_reason
        });
        return failed;
    }
    // =========================================================================
    // PAYMENT GATEWAY REFUND WEBHOOK HANDLER (IDEMPOTENT)
    // =========================================================================
    /**
     * Handles gateway refund webhooks (`refund.processed` / `refund.succeeded` / `refund.failed`).
     * Idempotent: never double-counts processed amount on retried webhooks.
     */
    async handleGatewayRefundWebhook(params) {
        const now = new Date();
        const isSuccess = params.eventType.toLowerCase().includes('processed') ||
            params.eventType.toLowerCase().includes('succeeded') ||
            params.eventType.toLowerCase().includes('success');
        const isFailed = params.eventType.toLowerCase().includes('failed');
        const result = await database_1.prisma.$transaction(async (tx) => {
            const reqRow = await tx.booking_refund_requests.findFirst({
                where: { payment_gateway_refund_id: params.gatewayRefundId }
            });
            if (!reqRow) {
                return { matched: false, refund: null };
            }
            // Row-level lock to serialize concurrent webhook deliveries
            await tx.$queryRaw `SELECT id FROM booking_refund_requests WHERE id = ${reqRow.id}::uuid FOR UPDATE`;
            const locked = await tx.booking_refund_requests.findUnique({ where: { id: reqRow.id } });
            if (!locked)
                return { matched: false, refund: null };
            // Already finalized -> idempotent no-op
            if (locked.status === 'SUCCESS') {
                return { matched: true, alreadyFinalized: true, refund: locked };
            }
            if (isSuccess) {
                const eligibleDec = new client_1.Prisma.Decimal(locked.eligible_refund_amount);
                const alreadyProcessed = new client_1.Prisma.Decimal(locked.processed_amount);
                const maxRemaining = eligibleDec.minus(alreadyProcessed);
                const settledTranche = params.amountRupees && params.amountRupees > 0
                    ? client_1.Prisma.Decimal.min(new client_1.Prisma.Decimal(params.amountRupees).toDecimalPlaces(2), maxRemaining)
                    : maxRemaining;
                const newProcessed = alreadyProcessed.plus(settledTranche).toDecimalPlaces(2);
                const newRemaining = eligibleDec.minus(newProcessed).toDecimalPlaces(2);
                const nextStatus = newRemaining.lte(0) ? 'SUCCESS' : 'PARTIALLY_SUCCESS';
                const saved = await tx.booking_refund_requests.update({
                    where: { id: locked.id },
                    data: {
                        processed_amount: newProcessed,
                        remaining_amount: newRemaining,
                        status: nextStatus,
                        processed_at: now,
                        failure_reason: null,
                        updated_at: now
                    }
                });
                await tx.pooja_bookings.updateMany({
                    where: { booking_id: locked.booking_id },
                    data: {
                        status: nextStatus === 'SUCCESS' ? 'REFUNDED' : 'CANCELLED',
                        refund_status: nextStatus,
                        updated_at: now
                    }
                });
                await tx.refund_audit_logs.create({
                    data: {
                        refund_request_id: locked.id,
                        previous_status: locked.status,
                        new_status: nextStatus,
                        action: 'GATEWAY_SUCCESS',
                        actor_role: 'WEBHOOK',
                        amount: settledTranche,
                        reference_id: params.gatewayRefundId,
                        remarks: `Payment gateway confirmed refund of ₹${settledTranche.toFixed(2)}`
                    }
                });
                return { matched: true, alreadyFinalized: false, refund: saved };
            }
            if (isFailed) {
                const saved = await tx.booking_refund_requests.update({
                    where: { id: locked.id },
                    data: {
                        status: 'FAILED',
                        failure_reason: params.failureReason || 'Bank refund failed at payment gateway',
                        updated_at: now
                    }
                });
                await tx.pooja_bookings.updateMany({
                    where: { booking_id: locked.booking_id },
                    data: { refund_status: 'FAILED', updated_at: now }
                });
                await tx.refund_audit_logs.create({
                    data: {
                        refund_request_id: locked.id,
                        previous_status: locked.status,
                        new_status: 'FAILED',
                        action: 'GATEWAY_FAILED',
                        actor_role: 'WEBHOOK',
                        reference_id: params.gatewayRefundId,
                        remarks: params.failureReason || 'Payment gateway reported refund failure'
                    }
                });
                return { matched: true, alreadyFinalized: false, refund: saved };
            }
            return { matched: true, alreadyFinalized: false, refund: locked };
        });
        if (result.matched && !result.alreadyFinalized && result.refund) {
            const r = result.refund;
            if (r.status === 'SUCCESS' || r.status === 'PARTIALLY_SUCCESS') {
                refund_notification_service_1.refundNotificationService.notifyCustomer({
                    customerId: r.customer_id,
                    event: r.status === 'SUCCESS'
                        ? refund_notification_service_1.REFUND_NOTIFICATION_EVENTS.BANK_SUCCESS
                        : refund_notification_service_1.REFUND_NOTIFICATION_EVENTS.PARTIAL_SETTLEMENT_PENDING,
                    refundId: r.id,
                    bookingId: r.booking_id,
                    refundMethod: r.refund_method,
                    status: r.status,
                    amount: Number(r.eligible_refund_amount),
                    processedAmount: Number(r.processed_amount),
                    remainingAmount: Number(r.remaining_amount),
                    currency: r.currency,
                    message: r.status === 'SUCCESS'
                        ? `Bank refund of ₹${Number(r.processed_amount).toFixed(2)} completed successfully.`
                        : `Bank refund tranche of ₹${Number(r.processed_amount).toFixed(2)} completed; ₹${Number(r.remaining_amount).toFixed(2)} awaiting settlement.`
                });
            }
            else if (r.status === 'FAILED') {
                refund_notification_service_1.refundNotificationService.notifyCustomer({
                    customerId: r.customer_id,
                    event: refund_notification_service_1.REFUND_NOTIFICATION_EVENTS.FAILED,
                    refundId: r.id,
                    bookingId: r.booking_id,
                    refundMethod: r.refund_method,
                    status: 'FAILED',
                    amount: Number(r.eligible_refund_amount),
                    processedAmount: Number(r.processed_amount),
                    remainingAmount: Number(r.remaining_amount),
                    currency: r.currency,
                    message: 'Bank refund failed at payment gateway. Your entitlement is preserved.',
                    reason: r.failure_reason
                });
            }
        }
        return result;
    }
    // =========================================================================
    // 10. ADMIN REFUND MANAGEMENT APIs
    // =========================================================================
    /**
     * GET /api/v1/admin/refunds
     */
    async listAdminRefunds(filter) {
        const page = Math.max(1, filter.page || 1);
        const limit = Math.min(100, Math.max(1, filter.limit || 20));
        const skip = (page - 1) * limit;
        const where = {};
        if (filter.method)
            where.refund_method = filter.method;
        if (filter.status)
            where.status = filter.status;
        if (filter.customerId)
            where.customer_id = BigInt(filter.customerId);
        if (filter.bookingId)
            where.booking_id = filter.bookingId;
        if (filter.from || filter.to) {
            where.created_at = {};
            if (filter.from)
                where.created_at.gte = new Date(filter.from);
            if (filter.to)
                where.created_at.lte = new Date(filter.to);
        }
        const [total, items] = await Promise.all([
            database_1.prisma.booking_refund_requests.count({ where }),
            database_1.prisma.booking_refund_requests.findMany({
                where,
                skip,
                take: limit,
                orderBy: { created_at: 'desc' },
                include: {
                    customer: { select: { user_id: true, full_name: true, mobile_no: true, email: true } },
                    approver: { select: { user_id: true, full_name: true } }
                }
            })
        ]);
        return {
            refunds: items.map((r) => ({
                ...this.formatRefundSummary(r),
                customer: {
                    userId: Number(r.customer.user_id),
                    name: r.customer.full_name,
                    mobileNo: r.customer.mobile_no,
                    email: r.customer.email
                },
                approver: r.approver
                    ? { userId: Number(r.approver.user_id), name: r.approver.full_name }
                    : null
            })),
            pagination: {
                total,
                page,
                limit,
                totalPages: Math.ceil(total / limit)
            }
        };
    }
    /**
     * GET /api/v1/admin/refunds/:refundId
     */
    async getAdminRefundDetails(refundId) {
        const refund = await database_1.prisma.booking_refund_requests.findUnique({
            where: { id: refundId },
            include: {
                customer: { select: { user_id: true, full_name: true, mobile_no: true, email: true } },
                approver: { select: { user_id: true, full_name: true } },
                payment_transactions: true,
                refund_audit_logs: {
                    orderBy: { created_at: 'desc' },
                    include: { actor: { select: { user_id: true, full_name: true } } }
                }
            }
        });
        if (!refund) {
            throw new app_error_1.NotFoundError('Refund request not found', 'REFUND_NOT_FOUND');
        }
        const booking = await database_1.prisma.pooja_bookings
            .findUnique({
            where: { booking_id: refund.booking_id },
            select: {
                booking_id: true,
                booking_number: true,
                status: true,
                price_snapshot: true,
                cancellation_reason: true,
                cancellation_fee: true,
                refund_amount: true,
                refund_status: true
            }
        })
            .catch(() => null);
        return {
            ...this.formatRefundSummary(refund),
            calculationSnapshot: refund.calculation_snapshot,
            customer: {
                userId: Number(refund.customer.user_id),
                name: refund.customer.full_name,
                mobileNo: refund.customer.mobile_no,
                email: refund.customer.email
            },
            approver: refund.approver
                ? { userId: Number(refund.approver.user_id), name: refund.approver.full_name }
                : null,
            booking,
            paymentTransaction: refund.payment_transactions
                ? {
                    paymentTransactionId: Number(refund.payment_transactions.payment_transaction_id),
                    gatewayOrderId: refund.payment_transactions.gateway_order_id,
                    gatewayPaymentId: refund.payment_transactions.gateway_payment_id,
                    amount: Number(refund.payment_transactions.amount),
                    paymentStatus: refund.payment_transactions.payment_status,
                    paymentMethod: refund.payment_transactions.payment_method
                }
                : null,
            auditHistory: refund.refund_audit_logs.map((l) => ({
                id: l.id,
                previousStatus: l.previous_status,
                newStatus: l.new_status,
                action: l.action,
                actorRole: l.actor_role,
                actor: l.actor ? { userId: Number(l.actor.user_id), name: l.actor.full_name } : null,
                amount: l.amount ? Number(l.amount) : null,
                referenceId: l.reference_id,
                remarks: l.remarks,
                metadata: l.metadata,
                createdAt: l.created_at.toISOString()
            }))
        };
    }
    /**
     * GET /api/v1/admin/refunds/summary
     */
    async getAdminRefundSummary() {
        const [statusGroups, methodGroups, totals] = await Promise.all([
            database_1.prisma.booking_refund_requests.groupBy({
                by: ['status'],
                _count: { _all: true },
                _sum: { eligible_refund_amount: true, processed_amount: true, remaining_amount: true }
            }),
            database_1.prisma.booking_refund_requests.groupBy({
                by: ['refund_method'],
                _count: { _all: true },
                _sum: { eligible_refund_amount: true, processed_amount: true }
            }),
            database_1.prisma.booking_refund_requests.aggregate({
                _count: { _all: true },
                _sum: { eligible_refund_amount: true, processed_amount: true, remaining_amount: true }
            })
        ]);
        const byStatus = {};
        for (const g of statusGroups) {
            byStatus[g.status] = {
                count: g._count._all,
                eligibleAmount: Number(g._sum.eligible_refund_amount ?? 0),
                processedAmount: Number(g._sum.processed_amount ?? 0),
                remainingAmount: Number(g._sum.remaining_amount ?? 0)
            };
        }
        const byMethod = {};
        for (const g of methodGroups) {
            byMethod[g.refund_method] = {
                count: g._count._all,
                eligibleAmount: Number(g._sum.eligible_refund_amount ?? 0),
                processedAmount: Number(g._sum.processed_amount ?? 0)
            };
        }
        return {
            totalRefunds: totals._count._all,
            totalEligibleAmount: Number(totals._sum.eligible_refund_amount ?? 0),
            totalProcessedAmount: Number(totals._sum.processed_amount ?? 0),
            totalRemainingAmount: Number(totals._sum.remaining_amount ?? 0),
            byStatus,
            byMethod,
            generatedAt: new Date().toISOString()
        };
    }
    /**
     * POST /api/v1/admin/refunds/:refundId/approve
     */
    async adminApproveRefund(adminUserId, refundId, remarks) {
        const now = new Date();
        const approved = await database_1.prisma.$transaction(async (tx) => {
            await tx.$queryRaw `SELECT id FROM booking_refund_requests WHERE id = ${refundId}::uuid FOR UPDATE`;
            const reqRow = await tx.booking_refund_requests.findUnique({ where: { id: refundId } });
            if (!reqRow) {
                throw new app_error_1.NotFoundError('Refund request not found', 'REFUND_NOT_FOUND');
            }
            if (reqRow.status !== 'PENDING') {
                throw new app_error_1.ConflictError(`Refund request cannot be approved because its status is already ${reqRow.status}`, 'REFUND_ALREADY_PROCESSED');
            }
            const saved = await tx.booking_refund_requests.update({
                where: { id: refundId },
                data: {
                    approved_by: adminUserId,
                    approved_at: now,
                    updated_at: now
                }
            });
            await tx.refund_audit_logs.create({
                data: {
                    refund_request_id: refundId,
                    previous_status: reqRow.status,
                    new_status: reqRow.status,
                    action: 'APPROVED',
                    actor_user_id: adminUserId,
                    actor_role: 'ADMIN',
                    amount: reqRow.remaining_amount,
                    remarks: remarks || 'Refund approved by admin for disbursement'
                }
            });
            return saved;
        });
        refund_notification_service_1.refundNotificationService.notifyCustomer({
            customerId: approved.customer_id,
            event: refund_notification_service_1.REFUND_NOTIFICATION_EVENTS.APPROVED,
            refundId: approved.id,
            bookingId: approved.booking_id,
            refundMethod: approved.refund_method,
            status: approved.status,
            amount: Number(approved.eligible_refund_amount),
            remainingAmount: Number(approved.remaining_amount),
            currency: approved.currency,
            message: 'Your refund request has been approved by our team.'
        });
        // Execute full remaining refund disbursement
        const processed = await this.executeRefundDisbursement({
            refundId: approved.id,
            amountToProcess: Number(approved.remaining_amount),
            actorUserId: adminUserId,
            actorRole: 'ADMIN',
            remarks
        });
        return this.formatRefundSummary(processed);
    }
    /**
     * POST /api/v1/admin/refunds/:refundId/reject
     */
    async adminRejectRefund(adminUserId, refundId, rejectionReason) {
        const now = new Date();
        const rejected = await database_1.prisma.$transaction(async (tx) => {
            await tx.$queryRaw `SELECT id FROM booking_refund_requests WHERE id = ${refundId}::uuid FOR UPDATE`;
            const reqRow = await tx.booking_refund_requests.findUnique({ where: { id: refundId } });
            if (!reqRow) {
                throw new app_error_1.NotFoundError('Refund request not found', 'REFUND_NOT_FOUND');
            }
            if (reqRow.status !== 'PENDING' && reqRow.status !== 'FAILED') {
                throw new app_error_1.ConflictError(`Refund request cannot be rejected in status ${reqRow.status}`, 'REFUND_NOT_REJECTABLE');
            }
            const saved = await tx.booking_refund_requests.update({
                where: { id: refundId },
                data: {
                    status: 'REJECTED',
                    approved_by: adminUserId,
                    rejection_reason: rejectionReason,
                    updated_at: now
                }
            });
            await tx.pooja_bookings.updateMany({
                where: { booking_id: reqRow.booking_id },
                data: { refund_status: 'REJECTED', updated_at: now }
            });
            await tx.refund_audit_logs.create({
                data: {
                    refund_request_id: refundId,
                    previous_status: reqRow.status,
                    new_status: 'REJECTED',
                    action: 'REJECTED',
                    actor_user_id: adminUserId,
                    actor_role: 'ADMIN',
                    remarks: rejectionReason
                }
            });
            return saved;
        });
        refund_notification_service_1.refundNotificationService.notifyCustomer({
            customerId: rejected.customer_id,
            event: refund_notification_service_1.REFUND_NOTIFICATION_EVENTS.REJECTED,
            refundId: rejected.id,
            bookingId: rejected.booking_id,
            refundMethod: rejected.refund_method,
            status: 'REJECTED',
            amount: Number(rejected.eligible_refund_amount),
            currency: rejected.currency,
            message: 'Your refund request has been rejected.',
            reason: rejectionReason
        });
        return this.formatRefundSummary(rejected);
    }
    /**
     * POST /api/v1/admin/refunds/:refundId/retry
     * Safely retries a FAILED bank refund (or optionally falls back to WALLET if admin authorizes it).
     */
    async adminRetryRefund(adminUserId, refundId, options) {
        const now = new Date();
        const retriedRow = await database_1.prisma.$transaction(async (tx) => {
            await tx.$queryRaw `SELECT id FROM booking_refund_requests WHERE id = ${refundId}::uuid FOR UPDATE`;
            const reqRow = await tx.booking_refund_requests.findUnique({ where: { id: refundId } });
            if (!reqRow) {
                throw new app_error_1.NotFoundError('Refund request not found', 'REFUND_NOT_FOUND');
            }
            if (reqRow.status !== 'FAILED') {
                throw new app_error_1.ConflictError(`Only FAILED refunds can be retried (current status: ${reqRow.status})`, 'REFUND_NOT_RETRYABLE');
            }
            const saved = await tx.booking_refund_requests.update({
                where: { id: refundId },
                data: {
                    retry_count: { increment: 1 },
                    updated_at: now
                }
            });
            await tx.refund_audit_logs.create({
                data: {
                    refund_request_id: refundId,
                    previous_status: 'FAILED',
                    new_status: 'FAILED',
                    action: 'RETRIED',
                    actor_user_id: adminUserId,
                    actor_role: 'ADMIN',
                    amount: reqRow.remaining_amount,
                    remarks: options?.remarks ||
                        (options?.fallbackToWallet
                            ? 'Admin authorized wallet fallback retry for failed bank refund'
                            : `Admin initiated retry attempt #${saved.retry_count}`)
                }
            });
            return saved;
        });
        const processed = await this.executeRefundDisbursement({
            refundId: retriedRow.id,
            amountToProcess: Number(retriedRow.remaining_amount),
            actorUserId: adminUserId,
            actorRole: 'ADMIN',
            methodOverride: options?.fallbackToWallet ? 'WALLET' : undefined,
            remarks: options?.remarks
        });
        return this.formatRefundSummary(processed);
    }
    /**
     * POST /api/v1/admin/refunds/:refundId/settle
     * Settles remaining refund balance (e.g., after SPLIT_REFUND or manual bank transfer confirmation).
     * Strictly enforces: processed_amount + settleAmount <= eligible_refund_amount.
     */
    async adminSettleRefund(adminUserId, refundId, dto) {
        const reqRow = await database_1.prisma.booking_refund_requests.findUnique({ where: { id: refundId } });
        if (!reqRow) {
            throw new app_error_1.NotFoundError('Refund request not found', 'REFUND_NOT_FOUND');
        }
        if (reqRow.status === 'SUCCESS') {
            throw new app_error_1.ConflictError('Refund is already fully settled', 'REFUND_ALREADY_SETTLED');
        }
        if (reqRow.status === 'REJECTED' || reqRow.status === 'CANCELLED') {
            throw new app_error_1.ConflictError(`Cannot settle refund in status ${reqRow.status}`, 'REFUND_NOT_SETTLABLE');
        }
        const remainingDec = new client_1.Prisma.Decimal(reqRow.remaining_amount);
        const settleDec = dto.amount
            ? new client_1.Prisma.Decimal(dto.amount).toDecimalPlaces(2)
            : remainingDec;
        if (settleDec.lte(0)) {
            throw new app_error_1.BadRequestError('Settlement amount must be positive', 'INVALID_AMOUNT');
        }
        if (settleDec.gt(remainingDec)) {
            throw new app_error_1.BadRequestError(`Settlement amount (${settleDec.toFixed(2)}) exceeds remaining refund entitlement (${remainingDec.toFixed(2)})`, 'EXCEEDS_ELIGIBLE_ENTITLEMENT');
        }
        const settleMethod = dto.method || reqRow.refund_method;
        // If settling to WALLET, execute actual ledger credit via executeRefundDisbursement
        if (settleMethod === 'WALLET') {
            const processed = await this.executeRefundDisbursement({
                refundId,
                amountToProcess: Number(settleDec.toFixed(2)),
                actorUserId: adminUserId,
                actorRole: 'ADMIN',
                methodOverride: 'WALLET',
                remarks: dto.remarks || 'Admin settled remaining refund to wallet'
            });
            return this.formatRefundSummary(processed);
        }
        // If confirming manual bank payout / external settlement reference
        const now = new Date();
        const updated = await database_1.prisma.$transaction(async (tx) => {
            await tx.$queryRaw `SELECT id FROM booking_refund_requests WHERE id = ${refundId}::uuid FOR UPDATE`;
            const locked = await tx.booking_refund_requests.findUnique({ where: { id: refundId } });
            if (!locked)
                throw new app_error_1.NotFoundError('Refund request not found', 'REFUND_NOT_FOUND');
            const curProcessed = new client_1.Prisma.Decimal(locked.processed_amount);
            const curEligible = new client_1.Prisma.Decimal(locked.eligible_refund_amount);
            const nextProcessed = curProcessed.plus(settleDec).toDecimalPlaces(2);
            if (nextProcessed.gt(curEligible)) {
                throw new app_error_1.BadRequestError('Total settled amount cannot exceed eligible refund entitlement', 'EXCEEDS_ELIGIBLE_ENTITLEMENT');
            }
            const nextRemaining = curEligible.minus(nextProcessed).toDecimalPlaces(2);
            const nextStatus = nextRemaining.lte(0) ? 'SUCCESS' : 'PARTIALLY_SUCCESS';
            const saved = await tx.booking_refund_requests.update({
                where: { id: refundId },
                data: {
                    processed_amount: nextProcessed,
                    remaining_amount: nextRemaining,
                    status: nextStatus,
                    payment_gateway_refund_id: dto.gatewayReference || locked.payment_gateway_refund_id,
                    approved_by: locked.approved_by || adminUserId,
                    approved_at: locked.approved_at || now,
                    processed_at: now,
                    failure_reason: null,
                    updated_at: now
                }
            });
            await tx.pooja_bookings.updateMany({
                where: { booking_id: locked.booking_id },
                data: {
                    status: nextStatus === 'SUCCESS' ? 'REFUNDED' : 'CANCELLED',
                    refund_status: nextStatus,
                    updated_at: now
                }
            });
            await tx.refund_audit_logs.create({
                data: {
                    refund_request_id: refundId,
                    previous_status: locked.status,
                    new_status: nextStatus,
                    action: nextStatus === 'SUCCESS' ? 'SETTLED' : 'PARTIALLY_SETTLED',
                    actor_user_id: adminUserId,
                    actor_role: 'ADMIN',
                    amount: settleDec,
                    reference_id: dto.gatewayReference || locked.payment_gateway_refund_id,
                    remarks: dto.remarks || `Admin settled ₹${settleDec.toFixed(2)} via BANK_ACCOUNT`
                }
            });
            return saved;
        });
        refund_notification_service_1.refundNotificationService.notifyCustomer({
            customerId: updated.customer_id,
            event: updated.status === 'SUCCESS'
                ? refund_notification_service_1.REFUND_NOTIFICATION_EVENTS.BANK_SUCCESS
                : refund_notification_service_1.REFUND_NOTIFICATION_EVENTS.PARTIAL_SETTLEMENT_PENDING,
            refundId: updated.id,
            bookingId: updated.booking_id,
            refundMethod: 'BANK_ACCOUNT',
            status: updated.status,
            amount: Number(updated.eligible_refund_amount),
            processedAmount: Number(updated.processed_amount),
            remainingAmount: Number(updated.remaining_amount),
            currency: updated.currency,
            message: updated.status === 'SUCCESS'
                ? `Your bank refund of ₹${Number(updated.eligible_refund_amount).toFixed(2)} has been fully settled.`
                : `₹${settleDec.toFixed(2)} settled; remaining ₹${Number(updated.remaining_amount).toFixed(2)} is awaiting settlement.`
        });
        return this.formatRefundSummary(updated);
    }
    /**
     * Admin-initiated booking refund (replaces status-only stub in pooja.service.ts — G-07).
     * Creates an audited booking_refund_requests record and executes real WALLET credit or Razorpay gateway refund.
     */
    async initiateAdminBookingRefund(params) {
        const { bookingId, adminUserId } = params;
        const requestedDec = new client_1.Prisma.Decimal(params.refundAmount).toDecimalPlaces(2);
        if (requestedDec.lte(0)) {
            throw new app_error_1.BadRequestError('Refund amount must be greater than zero', 'INVALID_AMOUNT');
        }
        const now = new Date();
        const reason = params.reason?.trim() || 'Admin initiated booking refund';
        const created = await database_1.prisma.$transaction(async (tx) => {
            const booking = await tx.pooja_bookings.findUnique({
                where: { booking_id: bookingId },
                include: { poojas: true }
            });
            if (!booking) {
                throw new app_error_1.NotFoundError('Booking not found', 'BOOKING_NOT_FOUND');
            }
            if (['PENDING_PAYMENT', 'REFUNDED'].includes(booking.status)) {
                throw new app_error_1.BadRequestError(`Cannot refund booking in status ${booking.status}`, 'INVALID_BOOKING_STATUS');
            }
            const existingRefund = await tx.booking_refund_requests.findFirst({
                where: {
                    booking_id: bookingId,
                    status: { notIn: ['REJECTED', 'CANCELLED'] }
                }
            });
            if (existingRefund) {
                throw new app_error_1.ConflictError('A refund request already exists for this booking', 'DUPLICATE_REFUND_REQUEST');
            }
            const priceObj = booking.price_snapshot;
            const paidAmountDec = new client_1.Prisma.Decimal(priceObj?.totalPrice ?? 0).toDecimalPlaces(2);
            if (paidAmountDec.gt(0) && requestedDec.gt(paidAmountDec)) {
                throw new app_error_1.BadRequestError(`Refund amount (₹${requestedDec.toFixed(2)}) exceeds paid booking total (₹${paidAmountDec.toFixed(2)})`, 'REFUND_EXCEEDS_PAID_AMOUNT');
            }
            const origPayment = await this.resolveOriginalPaymentForBooking(booking, tx);
            const selectedMethod = params.refundMethod ||
                (origPayment.paymentId?.startsWith('pay_') ? 'BANK_ACCOUNT' : 'WALLET');
            if (booking.slot_id) {
                const currentSlot = await tx.pooja_slots.findUnique({
                    where: { slot_id: booking.slot_id }
                });
                if (currentSlot) {
                    const newBookedCount = Math.max(0, (currentSlot.booked_count ?? 1) - 1);
                    await tx.pooja_slots.update({
                        where: { slot_id: booking.slot_id },
                        data: { booked_count: newBookedCount, status: 'AVAILABLE' }
                    });
                }
            }
            await tx.pooja_bookings.update({
                where: { booking_id: bookingId },
                data: {
                    status: 'CANCELLED',
                    cancellation_reason: reason,
                    refund_amount: requestedDec,
                    refund_status: 'PENDING',
                    updated_at: now
                }
            });
            await tx.pooja_booking_audit.create({
                data: {
                    booking_id: bookingId,
                    from_status: booking.status,
                    to_status: 'CANCELLED',
                    actor_id: adminUserId,
                    actor_role: 'ADMIN',
                    reason: `Admin initiated refund of ₹${requestedDec.toFixed(2)}: ${reason}`,
                    metadata: { refundAmount: requestedDec.toNumber(), refundMethod: selectedMethod }
                }
            });
            const reqRow = await tx.booking_refund_requests.create({
                data: {
                    customer_id: booking.user_id,
                    booking_id: booking.booking_id,
                    booking_type: 'POOJA',
                    payment_id: origPayment.paymentId,
                    payment_transaction_id: origPayment.paymentTransactionId,
                    refund_method: selectedMethod,
                    requested_amount: requestedDec,
                    eligible_refund_amount: requestedDec,
                    processed_amount: new client_1.Prisma.Decimal(0),
                    remaining_amount: requestedDec,
                    currency: 'INR',
                    status: 'PENDING',
                    refund_reason: reason,
                    idempotency_key: `admin_pooja_refund:${bookingId}`,
                    approved_by: adminUserId,
                    approved_at: now
                }
            });
            await tx.refund_audit_logs.create({
                data: {
                    refund_request_id: reqRow.id,
                    previous_status: null,
                    new_status: 'PENDING',
                    action: 'ADMIN_REFUND_INITIATED',
                    actor_user_id: adminUserId,
                    actor_role: 'ADMIN',
                    amount: requestedDec,
                    remarks: reason
                }
            });
            return reqRow;
        });
        const updatedRefund = await this.executeRefundDisbursement({
            refundId: created.id,
            amountToProcess: requestedDec.toNumber(),
            actorUserId: adminUserId,
            actorRole: 'ADMIN',
            remarks: reason
        });
        return {
            bookingId,
            refundId: updatedRefund.id,
            refundMethod: updatedRefund.refund_method,
            refundAmount: Number(updatedRefund.eligible_refund_amount),
            processedAmount: Number(updatedRefund.processed_amount),
            remainingAmount: Number(updatedRefund.remaining_amount),
            refundStatus: updatedRefund.status,
            paymentGatewayRefundId: updatedRefund.payment_gateway_refund_id,
            walletTransactionId: updatedRefund.wallet_transaction_id
                ? Number(updatedRefund.wallet_transaction_id)
                : null,
            message: updatedRefund.status === 'SUCCESS'
                ? 'Booking refund credited to customer wallet'
                : updatedRefund.status === 'PROCESSING'
                    ? 'Booking refund submitted to Razorpay gateway'
                    : 'Booking refund recorded and queued for retry/settlement'
        };
    }
    formatRefundSummary(r) {
        return {
            refundId: r.id,
            customerId: Number(r.customer_id),
            bookingId: r.booking_id,
            bookingType: r.booking_type,
            paymentId: r.payment_id,
            refundMethod: r.refund_method,
            requestedAmount: Number(r.requested_amount),
            eligibleRefundAmount: Number(r.eligible_refund_amount),
            processedAmount: Number(r.processed_amount),
            remainingAmount: Number(r.remaining_amount),
            currency: r.currency,
            status: r.status,
            refundReason: r.refund_reason,
            paymentGatewayRefundId: r.payment_gateway_refund_id,
            walletTransactionId: r.wallet_transaction_id ? Number(r.wallet_transaction_id) : null,
            approvedBy: r.approved_by ? Number(r.approved_by) : null,
            approvedAt: r.approved_at ? r.approved_at.toISOString() : null,
            processedAt: r.processed_at ? r.processed_at.toISOString() : null,
            failureReason: r.failure_reason,
            rejectionReason: r.rejection_reason,
            retryCount: r.retry_count,
            createdAt: r.created_at ? r.created_at.toISOString() : null,
            updatedAt: r.updated_at ? r.updated_at.toISOString() : null
        };
    }
}
exports.RefundService = RefundService;
exports.refundService = new RefundService();
