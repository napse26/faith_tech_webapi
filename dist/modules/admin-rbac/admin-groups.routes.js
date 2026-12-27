"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminRbacRoutes = void 0;
const express_1 = require("express");
const auth_middleware_1 = require("../../common/middleware/auth.middleware");
const admin_audit_middleware_1 = require("../../common/middleware/admin-audit.middleware");
const validate_1 = require("../../common/middleware/validate");
const admin_groups_controller_1 = require("./admin-groups.controller");
const admin_rbac_schemas_1 = require("./admin-rbac.schemas");
const router = (0, express_1.Router)();
router.use(auth_middleware_1.authenticateAdmin, (0, admin_audit_middleware_1.auditAdminWrites)('rbac'));
router.get('/permissions', (0, auth_middleware_1.requirePermission)('rbac.permissions.read'), admin_groups_controller_1.adminGroupsController.listPermissions);
router.get('/groups', (0, auth_middleware_1.requirePermission)('rbac.groups.read'), (0, validate_1.validate)({ query: admin_rbac_schemas_1.listGroupsQuerySchema }), admin_groups_controller_1.adminGroupsController.listGroups);
router.get('/groups/:groupId', (0, auth_middleware_1.requirePermission)('rbac.groups.read'), (0, validate_1.validate)({ params: admin_rbac_schemas_1.groupIdParamSchema }), admin_groups_controller_1.adminGroupsController.getGroup);
router.post('/groups', (0, auth_middleware_1.requirePermission)('rbac.groups.create'), (0, validate_1.validate)({ body: admin_rbac_schemas_1.createGroupSchema }), admin_groups_controller_1.adminGroupsController.createGroup);
router.patch('/groups/:groupId', (0, auth_middleware_1.requirePermission)('rbac.groups.update'), (0, validate_1.validate)({ params: admin_rbac_schemas_1.groupIdParamSchema, body: admin_rbac_schemas_1.updateGroupSchema }), admin_groups_controller_1.adminGroupsController.updateGroup);
router.put('/groups/:groupId/permissions', (0, auth_middleware_1.requirePermission)('rbac.groups.update'), (0, validate_1.validate)({
    params: admin_rbac_schemas_1.groupIdParamSchema,
    body: admin_rbac_schemas_1.replaceGroupPermissionsSchema,
}), admin_groups_controller_1.adminGroupsController.replaceGroupPermissions);
router.delete('/groups/:groupId', (0, auth_middleware_1.requirePermission)('rbac.groups.delete'), (0, validate_1.validate)({ params: admin_rbac_schemas_1.groupIdParamSchema }), admin_groups_controller_1.adminGroupsController.deleteGroup);
exports.adminRbacRoutes = router;
