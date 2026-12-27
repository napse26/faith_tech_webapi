"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminCustomersController = exports.AdminCustomersController = void 0;
const api_response_1 = require("../../common/types/api-response");
const admin_customers_service_1 = require("./admin-customers.service");
function extractActor(req) {
    const user = req.user;
    return {
        adminUserId: user?.userId !== undefined ? BigInt(user.userId) : undefined,
        actorIdentifier: user?.email,
        ipAddress: req.ip,
        userAgent: req.get('user-agent') ?? undefined,
        traceId: req.traceId,
    };
}
class AdminCustomersController {
    async listCustomers(req, res, next) {
        try {
            const data = await admin_customers_service_1.adminCustomersService.listCustomers(req.query);
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Customers retrieved', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    async getCustomerDetail(req, res, next) {
        try {
            const data = await admin_customers_service_1.adminCustomersService.getCustomerDetail(String(req.params.userId));
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Customer profile retrieved', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    async getCustomerActivity(req, res, next) {
        try {
            const data = await admin_customers_service_1.adminCustomersService.getCustomerActivity(String(req.params.userId));
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Customer activity retrieved', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    async updateCustomerStatus(req, res, next) {
        try {
            const data = await admin_customers_service_1.adminCustomersService.updateCustomerStatus(String(req.params.userId), req.body, extractActor(req));
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Customer status updated', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    async updateCustomerProfile(req, res, next) {
        try {
            const data = await admin_customers_service_1.adminCustomersService.updateCustomerProfile(String(req.params.userId), req.body, extractActor(req));
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Customer profile updated', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    async getConsultationDetail(req, res, next) {
        try {
            const data = await admin_customers_service_1.adminCustomersService.getCustomerConsultationDetail(String(req.params.userId), String(req.params.sessionId));
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Consultation detail retrieved', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    async getTicketDetail(req, res, next) {
        try {
            const data = await admin_customers_service_1.adminCustomersService.getCustomerTicketDetail(String(req.params.userId), String(req.params.ticketId));
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Support ticket detail retrieved', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    async revokeAllSessions(req, res, next) {
        try {
            const data = await admin_customers_service_1.adminCustomersService.revokeAllCustomerSessions(String(req.params.userId), req.body.reason, extractActor(req));
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Customer sessions revoked', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    async revokeSingleSession(req, res, next) {
        try {
            const reason = typeof req.body?.reason === 'string' && req.body.reason.trim().length >= 3
                ? req.body.reason.trim()
                : 'Admin revoked single customer session';
            const data = await admin_customers_service_1.adminCustomersService.revokeSingleCustomerSession(String(req.params.userId), String(req.params.sessionId), reason, extractActor(req));
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Customer session revoked', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    async listDeletionRequests(req, res, next) {
        try {
            const data = await admin_customers_service_1.adminCustomersService.listDeletionRequests(req.query);
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Deletion requests retrieved', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    async executeDeletion(req, res, next) {
        try {
            const data = await admin_customers_service_1.adminCustomersService.executeDeletion(String(req.params.id), extractActor(req));
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Customer account purged', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    async rejectDeletion(req, res, next) {
        try {
            const data = await admin_customers_service_1.adminCustomersService.rejectDeletion(String(req.params.id), req.body.reason, extractActor(req));
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Deletion request rejected', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
}
exports.AdminCustomersController = AdminCustomersController;
exports.adminCustomersController = new AdminCustomersController();
