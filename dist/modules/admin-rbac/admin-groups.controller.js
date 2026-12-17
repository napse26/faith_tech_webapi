"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminGroupsController = void 0;
const admin_groups_service_1 = require("./admin-groups.service");
exports.adminGroupsController = {
    async listPermissions(_req, res, next) {
        try {
            const data = await admin_groups_service_1.adminGroupsService.listPermissionsGrouped();
            res.json({ success: true, data });
        }
        catch (err) {
            next(err);
        }
    },
    async listGroups(req, res, next) {
        try {
            const data = await admin_groups_service_1.adminGroupsService.listGroups(req.query);
            res.json({ success: true, data });
        }
        catch (err) {
            next(err);
        }
    },
    async getGroup(req, res, next) {
        try {
            const data = await admin_groups_service_1.adminGroupsService.getGroupById(String(req.params.groupId));
            res.json({ success: true, data });
        }
        catch (err) {
            next(err);
        }
    },
    async createGroup(req, res, next) {
        try {
            const data = await admin_groups_service_1.adminGroupsService.createGroup(req, req.body);
            req.adminAuditRecorded = true;
            res.status(201).json({ success: true, data });
        }
        catch (err) {
            next(err);
        }
    },
    async updateGroup(req, res, next) {
        try {
            const data = await admin_groups_service_1.adminGroupsService.updateGroup(req, String(req.params.groupId), req.body);
            req.adminAuditRecorded = true;
            res.json({ success: true, data });
        }
        catch (err) {
            next(err);
        }
    },
    async replaceGroupPermissions(req, res, next) {
        try {
            const data = await admin_groups_service_1.adminGroupsService.replaceGroupPermissions(req, String(req.params.groupId), req.body.permissionKeys);
            req.adminAuditRecorded = true;
            res.json({ success: true, data });
        }
        catch (err) {
            next(err);
        }
    },
    async deleteGroup(req, res, next) {
        try {
            const data = await admin_groups_service_1.adminGroupsService.deleteGroup(req, String(req.params.groupId));
            req.adminAuditRecorded = true;
            res.json({ success: true, data });
        }
        catch (err) {
            next(err);
        }
    },
};
