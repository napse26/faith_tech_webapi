"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminPoojaRoutes = void 0;
const express_1 = require("express");
const admin_pooja_controller_1 = require("./admin-pooja.controller");
const auth_middleware_1 = require("../../common/middleware/auth.middleware");
const admin_audit_middleware_1 = require("../../common/middleware/admin-audit.middleware");
const validate_1 = require("../../common/middleware/validate");
const pooja_schemas_1 = require("./pooja.schemas");
const router = (0, express_1.Router)();
// Protect all admin endpoints with group-derived RBAC permissions
router.use(auth_middleware_1.authenticateAdmin, (0, admin_audit_middleware_1.auditAdminWrites)('poojas'));
// Catalog Management
router.get('/', (0, auth_middleware_1.requirePermission)('poojas.read'), admin_pooja_controller_1.adminPoojaController.listPoojas);
router.get('/:poojaId', (0, auth_middleware_1.requirePermission)('poojas.read'), admin_pooja_controller_1.adminPoojaController.getPoojaDetail);
router.post('/', (0, auth_middleware_1.requirePermission)('poojas.manage'), (0, validate_1.validate)({ body: pooja_schemas_1.createPoojaSchema }), admin_pooja_controller_1.adminPoojaController.createPooja);
router.put('/:poojaId', (0, auth_middleware_1.requirePermission)('poojas.manage'), (0, validate_1.validate)({ body: pooja_schemas_1.updatePoojaSchema }), admin_pooja_controller_1.adminPoojaController.updatePooja);
router.patch('/:poojaId/status', (0, auth_middleware_1.requirePermission)('poojas.manage'), admin_pooja_controller_1.adminPoojaController.setPoojaStatus);
// Packages Management
router.post('/:poojaId/packages', (0, auth_middleware_1.requirePermission)('poojas.manage'), (0, validate_1.validate)({ body: pooja_schemas_1.createPoojaPackageSchema }), admin_pooja_controller_1.adminPoojaController.createPackage);
router.put('/packages/:packageId', (0, auth_middleware_1.requirePermission)('poojas.manage'), (0, validate_1.validate)({ body: pooja_schemas_1.updatePoojaPackageSchema }), admin_pooja_controller_1.adminPoojaController.updatePackage);
router.delete('/packages/:packageId', (0, auth_middleware_1.requirePermission)('poojas.manage'), admin_pooja_controller_1.adminPoojaController.deletePackage);
// Addons Management
router.post('/:poojaId/addons', (0, auth_middleware_1.requirePermission)('poojas.manage'), (0, validate_1.validate)({ body: pooja_schemas_1.createPoojaAddonSchema }), admin_pooja_controller_1.adminPoojaController.createAddon);
router.put('/addons/:addonId', (0, auth_middleware_1.requirePermission)('poojas.manage'), (0, validate_1.validate)({ body: pooja_schemas_1.updatePoojaAddonSchema }), admin_pooja_controller_1.adminPoojaController.updateAddon);
router.delete('/addons/:addonId', (0, auth_middleware_1.requirePermission)('poojas.manage'), admin_pooja_controller_1.adminPoojaController.deleteAddon);
// Slots Bulk Creation
router.post('/:poojaId/slots/bulk', (0, auth_middleware_1.requirePermission)('poojas.manage'), (0, validate_1.validate)({ body: pooja_schemas_1.bulkCreateSlotsSchema }), admin_pooja_controller_1.adminPoojaController.bulkCreateSlots);
exports.adminPoojaRoutes = router;
