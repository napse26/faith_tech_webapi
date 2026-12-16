import { Router } from 'express';
import {
  authenticateAdmin,
  requirePermission,
} from '../../common/middleware/auth.middleware';
import { auditAdminWrites } from '../../common/middleware/admin-audit.middleware';
import { validate } from '../../common/middleware/validate';
import { adminGroupsController } from './admin-groups.controller';
import {
  createGroupSchema,
  groupIdParamSchema,
  listGroupsQuerySchema,
  replaceGroupPermissionsSchema,
  updateGroupSchema,
} from './admin-rbac.schemas';

const router = Router();

router.use(authenticateAdmin, auditAdminWrites('rbac'));

router.get(
  '/permissions',
  requirePermission('rbac.permissions.read'),
  adminGroupsController.listPermissions
);

router.get(
  '/groups',
  requirePermission('rbac.groups.read'),
  validate({ query: listGroupsQuerySchema }),
  adminGroupsController.listGroups
);

router.get(
  '/groups/:groupId',
  requirePermission('rbac.groups.read'),
  validate({ params: groupIdParamSchema }),
  adminGroupsController.getGroup
);

router.post(
  '/groups',
  requirePermission('rbac.groups.create'),
  validate({ body: createGroupSchema }),
  adminGroupsController.createGroup
);

router.patch(
  '/groups/:groupId',
  requirePermission('rbac.groups.update'),
  validate({ params: groupIdParamSchema, body: updateGroupSchema }),
  adminGroupsController.updateGroup
);

router.put(
  '/groups/:groupId/permissions',
  requirePermission('rbac.groups.update'),
  validate({
    params: groupIdParamSchema,
    body: replaceGroupPermissionsSchema,
  }),
  adminGroupsController.replaceGroupPermissions
);

router.delete(
  '/groups/:groupId',
  requirePermission('rbac.groups.delete'),
  validate({ params: groupIdParamSchema }),
  adminGroupsController.deleteGroup
);

export const adminRbacRoutes = router;
