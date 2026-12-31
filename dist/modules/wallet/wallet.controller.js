"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.walletController = exports.WalletController = void 0;
const database_1 = require("../../config/database");
const app_error_1 = require("../../common/errors/app-error");
const wallet_service_1 = require("./wallet.service");
const api_response_1 = require("../../common/types/api-response");
class WalletController {
    /**
     * 1. GET /api/v1/wallet: Wallet Overview
     */
    async getOverview(req, res, next) {
        try {
            const result = await wallet_service_1.walletService.getOverview(req.user.userId);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Wallet overview retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * 2. GET /api/v1/wallet/balance: Available & Held Balance
     */
    async getBalance(req, res, next) {
        try {
            const result = await wallet_service_1.walletService.getBalance(req.user.userId);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Wallet balance retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * 3. GET /api/v1/wallet/accounts: Account-wise Balances
     */
    async getAccounts(req, res, next) {
        try {
            const result = await wallet_service_1.walletService.getAccounts(req.user.userId);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Account-wise balances retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * 4. GET /api/v1/wallet/transactions: History
     */
    async getTransactions(req, res, next) {
        try {
            const result = await wallet_service_1.walletService.getTransactions(req.user.userId, req.query);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Wallet transactions retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * 5. GET /api/v1/wallet/transactions/:id: Transaction Details
     */
    async getTransactionDetails(req, res, next) {
        try {
            const id = BigInt(req.params.id);
            const result = await wallet_service_1.walletService.getTransactionById(req.user.userId, id);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Transaction details retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * 6. GET /api/v1/wallet/statement: Statement Summary
     */
    async getStatement(req, res, next) {
        try {
            const result = await wallet_service_1.walletService.getStatement(req.user.userId, req.query);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Wallet statement retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * 7. GET /api/v1/wallet/holds: Reserved Funds List
     */
    async getHolds(req, res, next) {
        try {
            const result = await wallet_service_1.walletService.getHolds(req.user.userId);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Wallet holds retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * 8. POST /api/v1/wallet/holds: Create Reserve Hold
     */
    async createHold(req, res, next) {
        try {
            const result = await wallet_service_1.walletService.createHold(req.user.userId, req.body);
            res.status(201).json((0, api_response_1.createSuccessResponse)(result, 'Funds reserved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * 9. POST /api/v1/wallet/holds/:ref/capture: Capture Hold
     */
    async captureHold(req, res, next) {
        try {
            const holdRef = req.params.ref;
            const result = await wallet_service_1.walletService.captureHold(req.user.userId, holdRef, req.body);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Hold captured and charged successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * 10. POST /api/v1/wallet/holds/:ref/release: Release Hold
     */
    async releaseHold(req, res, next) {
        try {
            const holdRef = req.params.ref;
            const result = await wallet_service_1.walletService.releaseHold(req.user.userId, holdRef, req.body?.reason);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Hold released successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * 11. GET /api/v1/wallet/limits: Limits
     */
    async getLimits(req, res, next) {
        try {
            const result = await wallet_service_1.walletService.getLimits();
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Wallet limits retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * 12. GET /api/v1/wallet/credit-lots: Lots
     */
    async getCreditLots(req, res, next) {
        try {
            const result = await wallet_service_1.walletService.getCreditLots(req.user.userId);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Credit lots retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * 13. GET /api/v1/wallet/recharge-plans: Plans
     */
    async getRechargePlans(req, res, next) {
        try {
            const result = await wallet_service_1.walletService.getRechargePlans();
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Recharge plans retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * 14. POST /api/v1/wallet/refund-requests: Request Refund
     */
    async createRefundRequest(req, res, next) {
        try {
            const result = await wallet_service_1.walletService.createRefundRequest(req.user.userId, req.body);
            res.status(201).json((0, api_response_1.createSuccessResponse)(result, 'Refund request submitted successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * 15. GET /api/v1/wallet/refund-requests: List
     */
    async getRefundRequests(req, res, next) {
        try {
            const result = await wallet_service_1.walletService.getRefundRequests(req.user.userId);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Refund requests retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * 16. GET /api/v1/wallet/refund-requests/:id: Details
     */
    async getRefundRequestDetails(req, res, next) {
        try {
            const id = req.params.id;
            const result = await wallet_service_1.walletService.getRefundRequestById(req.user.userId, id);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Refund request details retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * 17. POST /api/v1/wallet/refund-requests/:id/cancel: Cancel
     */
    async cancelRefundRequest(req, res, next) {
        try {
            const id = req.params.id;
            const result = await wallet_service_1.walletService.cancelRefundRequest(req.user.userId, id);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Refund request cancelled successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * 18. GET /api/v1/wallet/chat-transactions: User-wise Chat Consultation Transactions
     */
    async getChatTransactions(req, res, next) {
        try {
            const page = req.query.page ? parseInt(req.query.page, 10) : 1;
            const limit = req.query.limit ? parseInt(req.query.limit, 10) : 10;
            const result = await wallet_service_1.walletService.getChatTransactions(req.user.userId, { page, limit });
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'User chat transaction history retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * 19. GET /api/v1/wallet/receipts: Customer's payment receipts
     */
    async getReceipts(req, res, next) {
        try {
            const userId = BigInt(req.user.userId);
            const page = Math.max(1, parseInt(String(req.query.page ?? '1'), 10) || 1);
            const limit = Math.min(50, Math.max(1, parseInt(String(req.query.limit ?? '20'), 10) || 20));
            const [total, orders] = await Promise.all([
                database_1.prisma.payment_orders.count({ where: { user_id: userId } }),
                database_1.prisma.payment_orders.findMany({
                    where: { user_id: userId },
                    skip: (page - 1) * limit,
                    take: limit,
                    orderBy: { created_at: 'desc' },
                }),
            ]);
            const toInr = (v) => {
                const p = Math.round((Number(v ?? 0) || 0) * 100);
                return (p / 100).toFixed(2);
            };
            const items = orders.map((o) => ({
                receiptNumber: `RCP-${o.order_id}`,
                orderId: o.order_id,
                gatewayOrderId: o.gateway_order_id ?? null,
                baseAmountInr: toInr(o.base_amount ?? o.amount),
                gstPercentage: Number(o.gst_percentage ?? 18),
                gstAmountInr: toInr(o.gst_amount),
                bonusAmountInr: toInr(o.bonus_amount ?? 0),
                totalPaidInr: toInr(o.total_payable ?? o.amount),
                currency: o.currency ?? 'INR',
                paymentGateway: o.payment_gateway ?? 'RAZORPAY',
                status: o.status ?? 'CREATED',
                createdAt: o.created_at ? o.created_at.toISOString() : null,
            }));
            res.status(200).json((0, api_response_1.createSuccessResponse)({ items, total, page, totalPages: Math.max(1, Math.ceil(total / limit)) }, 'Payment receipts retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * 20. GET /api/v1/wallet/receipts/:orderId: Single customer payment receipt
     */
    async getReceiptByOrderId(req, res, next) {
        try {
            const userId = BigInt(req.user.userId);
            const orderId = String(req.params.orderId);
            const order = await database_1.prisma.payment_orders.findFirst({
                where: { order_id: orderId, user_id: userId },
                include: {
                    users: { select: { user_id: true, full_name: true, mobile_no: true, email: true } },
                },
            });
            if (!order) {
                throw new app_error_1.NotFoundError('Payment receipt not found', 'RECEIPT_NOT_FOUND');
            }
            const toInr = (v) => {
                const p = Math.round((Number(v ?? 0) || 0) * 100);
                return (p / 100).toFixed(2);
            };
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
                baseAmountInr: toInr(order.base_amount ?? order.amount),
                gstPercentage: Number(order.gst_percentage ?? 18),
                gstAmountInr: toInr(order.gst_amount),
                bonusAmountInr: toInr(order.bonus_amount ?? 0),
                totalPaidInr: toInr(order.total_payable ?? order.amount),
                currency: order.currency ?? 'INR',
                paymentGateway: order.payment_gateway ?? 'RAZORPAY',
                status: order.status ?? 'CREATED',
                createdAt: order.created_at ? order.created_at.toISOString() : null,
            }, 'Payment receipt retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
}
exports.WalletController = WalletController;
exports.walletController = new WalletController();
