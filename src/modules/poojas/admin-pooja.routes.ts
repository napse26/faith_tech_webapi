import { Router } from 'express';
import { adminPoojaController } from './admin-pooja.controller';
import { authenticateAdmin, requirePermission } from '../../common/middleware/auth.middleware';
import { auditAdminWrites } from '../../common/middleware/admin-audit.middleware';
import { validate } from '../../common/middleware/validate';
import {
  createPoojaSchema,
  updatePoojaSchema,
  createPoojaPackageSchema,
  updatePoojaPackageSchema,
  createPoojaAddonSchema,
  updatePoojaAddonSchema,
  bulkCreateSlotsSchema,
  adminAssignPriestSchema,
  adminUpdateBookingStatusSchema,
  adminSetLiveSessionSchema,
  adminProcessRefundSchema
} from './pooja.schemas';

const router = Router();

// Protect all admin endpoints with group-derived RBAC permissions
router.use(authenticateAdmin, auditAdminWrites('poojas'));

// Catalog Management
router.get('/', requirePermission('poojas.read'), adminPoojaController.listPoojas);
router.get('/:poojaId', requirePermission('poojas.read'), adminPoojaController.getPoojaDetail);
router.post('/', requirePermission('poojas.manage'), validate({ body: createPoojaSchema }), adminPoojaController.createPooja);
router.put('/:poojaId', requirePermission('poojas.manage'), validate({ body: updatePoojaSchema }), adminPoojaController.updatePooja);
router.patch('/:poojaId/status', requirePermission('poojas.manage'), adminPoojaController.setPoojaStatus);

// Packages Management
router.post('/:poojaId/packages', requirePermission('poojas.manage'), validate({ body: createPoojaPackageSchema }), adminPoojaController.createPackage);
router.put('/packages/:packageId', requirePermission('poojas.manage'), validate({ body: updatePoojaPackageSchema }), adminPoojaController.updatePackage);
router.delete('/packages/:packageId', requirePermission('poojas.manage'), adminPoojaController.deletePackage);

// Addons Management
router.post('/:poojaId/addons', requirePermission('poojas.manage'), validate({ body: createPoojaAddonSchema }), adminPoojaController.createAddon);
router.put('/addons/:addonId', requirePermission('poojas.manage'), validate({ body: updatePoojaAddonSchema }), adminPoojaController.updateAddon);
router.delete('/addons/:addonId', requirePermission('poojas.manage'), adminPoojaController.deleteAddon);

// Slots Bulk Creation
router.post('/:poojaId/slots/bulk', requirePermission('poojas.manage'), validate({ body: bulkCreateSlotsSchema }), adminPoojaController.bulkCreateSlots);

export const adminPoojaRoutes = router;
