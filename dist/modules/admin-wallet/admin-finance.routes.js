"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminFinanceRoutes = void 0;
exports.toPaise = toPaise;
exports.paiseToInr = paiseToInr;
const express_1 = require("express");
const database_1 = require("../../config/database");
const auth_middleware_1 = require("../../common/middleware/auth.middleware");
const admin_audit_middleware_1 = require("../../common/middleware/admin-audit.middleware");
const api_response_1 = require("../../common/types/api-response");
/** Convert Decimal/number INR to integer paise to prevent float drift. */
function toPaise(val) {
    const n = Number(val ?? 0);
    return Number.isFinite(n) ? Math.round(n * 100) : 0;
}
/** Format integer paise as 2-decimal INR string. */
function paiseToInr(paise) {
    return (paise / 100).toFixed(2);
}
const router = (0, express_1.Router)();
router.use(auth_middleware_1.authenticateAdmin, (0, admin_audit_middleware_1.auditAdminWrites)('finance'));
/**
 * GET /api/v1/admin/payouts
 * Strictly READ-ONLY view of astrologer_withdrawals in v1 (no execution, no fabricated UTRs).
 */
router.get('/payouts', (0, auth_middleware_1.requirePermission)('payouts.read'), async (req, res, next) => {
    try {
        const page = Math.max(1, parseInt(String(req.query.page ?? '1'), 10) || 1);
        const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit ?? '20'), 10) || 20));
        const status = typeof req.query.status === 'string' && req.query.status.trim()
            ? req.query.status.trim().toUpperCase()
            : undefined;
        const where = status ? { status } : undefined;
        const [total, rows, agg] = await Promise.all([
            database_1.prisma.astrologer_withdrawals.count({ where }),
            database_1.prisma.astrologer_withdrawals.findMany({
                where,
                skip: (page - 1) * limit,
                take: limit,
                orderBy: { requested_at: 'desc' },
                include: {
                    astrologers: {
                        select: {
                            astrologer_id: true,
                            display_name: true,
                            legal_name: true,
                        },
                    },
                },
            }),
            database_1.prisma.astrologer_withdrawals.aggregate({
                where,
                _sum: {
                    gross_amount: true,
                    tds_amount: true,
                    net_payout_amount: true,
                },
            }),
        ]);
        const items = rows.map((w) => ({
            withdrawalId: w.withdrawal_id,
            astrologerId: String(w.astrologer_id),
            astrologerName: w.astrologers?.display_name ||
                w.astrologers?.legal_name ||
                `Astrologer #${String(w.astrologer_id)}`,
            grossAmountInr: paiseToInr(toPaise(w.gross_amount)),
            tdsInr: paiseToInr(toPaise(w.tds_amount)),
            netAmountInr: paiseToInr(toPaise(w.net_payout_amount)),
            payoutMethod: w.payout_method,
            utrReference: w.utr_reference ?? null,
            status: w.status,
            requestedAt: w.requested_at.toISOString(),
            processedAt: w.processed_at ? w.processed_at.toISOString() : null,
        }));
        res.status(200).json((0, api_response_1.createSuccessResponse)({
            items,
            total,
            page,
            totalPages: Math.max(1, Math.ceil(total / limit)),
            summary: {
                totalGrossInr: paiseToInr(toPaise(agg._sum.gross_amount)),
                totalTdsWithheldInr: paiseToInr(toPaise(agg._sum.tds_amount)),
                totalNetPayableInr: paiseToInr(toPaise(agg._sum.net_payout_amount)),
            },
        }, 'Astrologer withdrawals retrieved successfully', req.traceId));
    }
    catch (error) {
        next(error);
    }
});
/**
 * GET /api/v1/admin/payments/orders
 * Read-only Razorpay payment_orders inspection for reconciliation.
 */
router.get('/payments/orders', (0, auth_middleware_1.requirePermission)('wallets.reconciliation.read'), async (req, res, next) => {
    try {
        const page = Math.max(1, parseInt(String(req.query.page ?? '1'), 10) || 1);
        const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit ?? '25'), 10) || 25));
        const status = typeof req.query.status === 'string' && req.query.status.trim()
            ? req.query.status.trim().toUpperCase()
            : undefined;
        const where = status ? { status } : undefined;
        const [total, orders] = await Promise.all([
            database_1.prisma.payment_orders.count({ where }),
            database_1.prisma.payment_orders.findMany({
                where,
                skip: (page - 1) * limit,
                take: limit,
                orderBy: { created_at: 'desc' },
                include: {
                    users: { select: { user_id: true, full_name: true, mobile_no: true } },
                },
            }),
        ]);
        const items = orders.map((o) => {
            const basePaise = toPaise(o.base_amount ?? o.amount);
            const gstPaise = toPaise(o.gst_amount);
            const totalPaise = toPaise(o.total_payable ?? o.amount);
            return {
                orderId: o.order_id,
                gatewayOrderId: o.gateway_order_id ?? null,
                userId: String(o.user_id),
                customerName: o.users?.full_name ?? null,
                mobileNo: o.users?.mobile_no ?? null,
                baseAmountInr: paiseToInr(basePaise),
                gstAmountInr: paiseToInr(gstPaise),
                totalPayableInr: paiseToInr(totalPaise),
                paymentGateway: o.payment_gateway ?? 'RAZORPAY',
                status: o.status ?? 'CREATED',
                createdAt: o.created_at ? o.created_at.toISOString() : null,
            };
        });
        res.status(200).json((0, api_response_1.createSuccessResponse)({ items, total, page, totalPages: Math.max(1, Math.ceil(total / limit)) }, 'Payment orders retrieved successfully', req.traceId));
    }
    catch (error) {
        next(error);
    }
});
/**
 * GET /api/v1/admin/payments/orders/:orderId/receipt
 * Admin tax receipt / billing breakdown for any customer wallet recharge order.
 */
router.get('/payments/orders/:orderId/receipt', (0, auth_middleware_1.requirePermission)('wallets.read'), async (req, res, next) => {
    try {
        const orderId = String(req.params.orderId);
        const order = await database_1.prisma.payment_orders.findUnique({
            where: { order_id: orderId },
            include: {
                users: { select: { user_id: true, full_name: true, mobile_no: true, email: true } },
            },
        });
        if (!order) {
            res.status(404).json({ success: false, message: 'Payment receipt not found' });
            return;
        }
        const basePaise = toPaise(order.base_amount ?? order.amount);
        const gstPaise = toPaise(order.gst_amount);
        const bonusPaise = toPaise(order.bonus_amount ?? 0);
        const totalPaise = toPaise(order.total_payable ?? order.amount);
        res.status(200).json((0, api_response_1.createSuccessResponse)({
            receiptNumber: `RCP-${order.order_id}`,
            orderId: order.order_id,
            gatewayOrderId: order.gateway_order_id ?? null,
            customer: {
                userId: String(order.user_id),
                fullName: order.users?.full_name ?? null,
                mobileNo: order.users?.mobile_no ?? '',
                email: order.users?.email ?? null,
            },
            baseAmountInr: paiseToInr(basePaise),
            gstPercentage: Number(order.gst_percentage ?? 18),
            gstAmountInr: paiseToInr(gstPaise),
            bonusAmountInr: paiseToInr(bonusPaise),
            totalPaidInr: paiseToInr(totalPaise),
            currency: order.currency ?? 'INR',
            paymentGateway: order.payment_gateway ?? 'RAZORPAY',
            status: order.status ?? 'CREATED',
            createdAt: order.created_at ? order.created_at.toISOString() : null,
        }, 'Payment receipt retrieved successfully', req.traceId));
    }
    catch (error) {
        next(error);
    }
});
/**
 * GET /api/v1/admin/finance/gst-revenue-report
 * Locked Finance Logic (FINANCE_FORMULAS.md): integer-paise separation of GST Liability vs Platform Revenue vs Astrologer Payable vs TDS Withheld.
 */
router.get('/finance/gst-revenue-report', (0, auth_middleware_1.requirePermission)('wallets.read'), async (req, res, next) => {
    try {
        const [paymentOrdersAgg, chatAgg, poojaBookings, withdrawalsAgg, financeSetting,] = await Promise.all([
            database_1.prisma.payment_orders.aggregate({
                where: { status: 'SUCCESS' },
                _count: { order_id: true },
                _sum: {
                    base_amount: true,
                    amount: true,
                    gst_amount: true,
                    total_payable: true,
                },
            }),
            database_1.prisma.chat_sessions.aggregate({
                where: { status: { in: ['COMPLETED', 'ENDED'] } },
                _count: { chat_session_id: true },
                _sum: {
                    gross_amount: true,
                    platform_commission: true,
                    astrologer_earning: true,
                },
            }),
            database_1.prisma.pooja_bookings.findMany({
                where: {
                    status: { in: ['CONFIRMED', 'PRIEST_ASSIGNED', 'IN_PROGRESS', 'COMPLETED'] },
                },
                select: { price_snapshot: true },
            }),
            database_1.prisma.astrologer_withdrawals.aggregate({
                _sum: {
                    gross_amount: true,
                    tds_amount: true,
                    net_payout_amount: true,
                },
            }),
            database_1.prisma.platform_settings.findUnique({
                where: { key: 'finance_defaults' },
                select: { value_json: true },
            }),
        ]);
        const settingsJson = financeSetting?.value_json ?? {};
        const pujaCommissionPct = Number(settingsJson.defaultCommissionPct ?? 20);
        const baseRechargePaise = toPaise(paymentOrdersAgg._sum.base_amount ?? paymentOrdersAgg._sum.amount);
        const gstCollectedPaise = toPaise(paymentOrdersAgg._sum.gst_amount);
        const totalGatewayCollectedPaise = toPaise(paymentOrdersAgg._sum.total_payable ?? paymentOrdersAgg._sum.amount);
        const consultationGrossPaise = toPaise(chatAgg._sum.gross_amount);
        const consultationCommissionPaise = toPaise(chatAgg._sum.platform_commission);
        const astrologerEarningsPaise = toPaise(chatAgg._sum.astrologer_earning);
        let pujaGrossPaise = 0;
        for (const b of poojaBookings) {
            const snap = b.price_snapshot;
            pujaGrossPaise += toPaise(snap?.totalPrice ?? 0);
        }
        const pujaMarginPaise = Math.round((pujaGrossPaise * pujaCommissionPct) / 100);
        const totalPlatformRevenuePaise = consultationCommissionPaise + pujaMarginPaise;
        const totalWithdrawalsGrossPaise = toPaise(withdrawalsAgg._sum.gross_amount);
        const tdsWithheldPaise = toPaise(withdrawalsAgg._sum.tds_amount);
        const netWithdrawalsPayablePaise = toPaise(withdrawalsAgg._sum.net_payout_amount);
        res.status(200).json((0, api_response_1.createSuccessResponse)({
            gstCollectedLiabilityInr: paiseToInr(gstCollectedPaise),
            baseWalletRechargeCreditedInr: paiseToInr(baseRechargePaise),
            totalGatewayCashInflowInr: paiseToInr(totalGatewayCollectedPaise),
            platformRevenue: {
                totalRevenueInr: paiseToInr(totalPlatformRevenuePaise),
                consultationCommissionInr: paiseToInr(consultationCommissionPaise),
                pujaMarginInr: paiseToInr(pujaMarginPaise),
                pujaCommissionPctAssumed: pujaCommissionPct,
            },
            consultations: {
                completedCount: chatAgg._count.chat_session_id,
                grossBillingInr: paiseToInr(consultationGrossPaise),
                astrologerEarningsPayableInr: paiseToInr(astrologerEarningsPaise),
            },
            pujas: {
                confirmedCount: poojaBookings.length,
                grossBillingInr: paiseToInr(pujaGrossPaise),
            },
            withdrawals: {
                grossRequestedInr: paiseToInr(totalWithdrawalsGrossPaise),
                tdsWithheldInr: paiseToInr(tdsWithheldPaise),
                netPayoutInr: paiseToInr(netWithdrawalsPayablePaise),
            },
        }, 'GST vs Revenue report generated successfully', req.traceId));
    }
    catch (error) {
        next(error);
    }
});
/**
 * GET /api/v1/admin/finance/commission-ledger
 * Paginated read-only ledger of completed consultation commissions.
 */
router.get('/finance/commission-ledger', (0, auth_middleware_1.requirePermission)('wallets.read'), async (req, res, next) => {
    try {
        const page = Math.max(1, parseInt(String(req.query.page ?? '1'), 10) || 1);
        const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit ?? '20'), 10) || 20));
        const where = { status: { in: ['COMPLETED', 'ENDED'] } };
        const [total, sessions] = await Promise.all([
            database_1.prisma.chat_sessions.count({ where }),
            database_1.prisma.chat_sessions.findMany({
                where,
                skip: (page - 1) * limit,
                take: limit,
                orderBy: { ended_at: 'desc' },
                include: {
                    astrologers: { select: { astrologer_id: true, display_name: true } },
                },
            }),
        ]);
        const items = sessions.map((s) => ({
            sessionId: s.chat_session_id,
            astrologerId: String(s.astrologer_id),
            astrologerName: s.astrologers?.display_name ?? `Astrologer #${String(s.astrologer_id)}`,
            billableMinutes: s.billable_minutes,
            commissionPct: Number(s.commission_percentage ?? 0),
            grossAmountInr: paiseToInr(toPaise(s.gross_amount)),
            platformCommissionInr: paiseToInr(toPaise(s.platform_commission)),
            astrologerEarningInr: paiseToInr(toPaise(s.astrologer_earning)),
            endedAt: s.ended_at ? s.ended_at.toISOString() : null,
        }));
        res.status(200).json((0, api_response_1.createSuccessResponse)({ items, total, page, totalPages: Math.max(1, Math.ceil(total / limit)) }, 'Commission ledger retrieved successfully', req.traceId));
    }
    catch (error) {
        next(error);
    }
});
exports.adminFinanceRoutes = router;
