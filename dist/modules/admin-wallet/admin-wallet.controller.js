"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminWalletController = exports.AdminWalletController = void 0;
const wallet_service_1 = require("../wallet/wallet.service");
const api_response_1 = require("../../common/types/api-response");
class AdminWalletController {
    /**
     * GET /api/v1/admin/wallets: Search wallets
     */
    async getWallets(req, res, next) {
        try {
            const result = await wallet_service_1.walletService.adminGetWallets(req.query);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Customer wallets retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * GET /api/v1/admin/wallets/{userId}: Customer wallet details
     */
    async getWalletDetails(req, res, next) {
        try {
            const targetUserId = BigInt(req.params.userId);
            const result = await wallet_service_1.walletService.adminGetWalletDetails(targetUserId);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Customer wallet details retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * POST /api/v1/admin/wallets/{userId}/credit: Admin credit
     */
    async creditWallet(req, res, next) {
        try {
            const targetUserId = BigInt(req.params.userId);
            const result = await wallet_service_1.walletService.adminCredit(req.user.userId, targetUserId, req.body);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Customer wallet credited successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * POST /api/v1/admin/wallets/{userId}/debit: Admin debit
     */
    async debitWallet(req, res, next) {
        try {
            const targetUserId = BigInt(req.params.userId);
            const result = await wallet_service_1.walletService.adminDebit(req.user.userId, targetUserId, req.body);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Customer wallet debited successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * POST /api/v1/admin/wallets/{userId}/block: Block wallet
     */
    async blockWallet(req, res, next) {
        try {
            const targetUserId = BigInt(req.params.userId);
            const result = await wallet_service_1.walletService.adminSetWalletStatus(targetUserId, 'BLOCKED');
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Wallet blocked successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * POST /api/v1/admin/wallets/{userId}/unblock: Unblock wallet
     */
    async unblockWallet(req, res, next) {
        try {
            const targetUserId = BigInt(req.params.userId);
            const result = await wallet_service_1.walletService.adminSetWalletStatus(targetUserId, 'ACTIVE');
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Wallet unblocked successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * GET /api/v1/admin/wallet/transactions: Search all transactions
     */
    async getAllTransactions(req, res, next) {
        try {
            const result = await wallet_service_1.walletService.adminGetTransactions(req.query);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'All wallet transactions retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * GET /api/v1/admin/wallet/refunds: Refund management
     */
    async getRefunds(req, res, next) {
        try {
            const result = await wallet_service_1.walletService.adminGetRefundRequests(req.query);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Refund requests retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * POST /api/v1/admin/wallet/refunds/{id}/approve: Approve refund
     */
    async approveRefund(req, res, next) {
        try {
            const refundId = req.params.id;
            const result = await wallet_service_1.walletService.adminReviewRefund(req.user.userId, refundId, 'APPROVED', req.body?.adminRemarks);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Refund request approved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * POST /api/v1/admin/wallet/refunds/{id}/reject: Reject refund
     */
    async rejectRefund(req, res, next) {
        try {
            const refundId = req.params.id;
            const result = await wallet_service_1.walletService.adminReviewRefund(req.user.userId, refundId, 'REJECTED', req.body?.adminRemarks);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Refund request rejected', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * GET /api/v1/admin/wallet/reconciliation: Reconciliation
     */
    async getReconciliation(req, res, next) {
        try {
            const result = await wallet_service_1.walletService.adminGetReconciliationReport();
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Wallet reconciliation report generated successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * GET /api/v1/admin/wallet/reports: Financial reports
     */
    async getFinancialReports(req, res, next) {
        try {
            const result = await wallet_service_1.walletService.adminGetFinancialReports();
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Financial reports retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
}
exports.AdminWalletController = AdminWalletController;
exports.adminWalletController = new AdminWalletController();
