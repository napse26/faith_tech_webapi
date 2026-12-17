"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminUsersController = void 0;
const admin_users_service_1 = require("./admin-users.service");
exports.adminUsersController = {
    async listUsers(req, res, next) {
        try {
            const data = await admin_users_service_1.adminUsersService.listAdminUsers(req.query);
            res.json({ success: true, data });
        }
        catch (err) {
            next(err);
        }
    },
    async getUser(req, res, next) {
        try {
            const data = await admin_users_service_1.adminUsersService.getAdminUserById(BigInt(String(req.params.userId)));
            res.json({ success: true, data });
        }
        catch (err) {
            next(err);
        }
    },
    async createUser(req, res, next) {
        try {
            const data = await admin_users_service_1.adminUsersService.createAdminUser(req, req.body);
            req.adminAuditRecorded = true;
            res.status(201).json({ success: true, data });
        }
        catch (err) {
            next(err);
        }
    },
    async updateUser(req, res, next) {
        try {
            const data = await admin_users_service_1.adminUsersService.updateAdminUser(req, BigInt(String(req.params.userId)), req.body);
            req.adminAuditRecorded = true;
            res.json({ success: true, data });
        }
        catch (err) {
            next(err);
        }
    },
    async assignGroups(req, res, next) {
        try {
            const data = await admin_users_service_1.adminUsersService.assignUserGroups(req, BigInt(String(req.params.userId)), req.body.groupIds);
            req.adminAuditRecorded = true;
            res.json({ success: true, data });
        }
        catch (err) {
            next(err);
        }
    },
    async resetPassword(req, res, next) {
        try {
            const data = await admin_users_service_1.adminUsersService.resetAdminPassword(req, BigInt(String(req.params.userId)), req.body.newPassword);
            req.adminAuditRecorded = true;
            res.json({ success: true, data });
        }
        catch (err) {
            next(err);
        }
    },
};
