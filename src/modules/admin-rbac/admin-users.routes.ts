import { Router } from 'express';
import {
  authenticateAdmin,
  requirePermission,
} from '../../common/middleware/auth.middleware';
import { auditAdminWrites } from '../../common/middleware/admin-audit.middleware';
import { validate } from '../../common/middleware/validate';
import { adminUsersController } from './admin-users.controller';
import {
  assignUserGroupsSchema,
  createAdminUserSchema,
  listAdminUsersQuerySchema,
  resetAdminPasswordSchema,
  staffUserIdParamSchema,
  updateAdminUserSchema,
} from './admin-rbac.schemas';

const router = Router();

router.use(authenticateAdmin, auditAdminWrites('rbac'));

router.get(
  '/users',
  requirePermission('rbac.users.read'),
  validate({ query: listAdminUsersQuerySchema }),
  adminUsersController.listUsers
);

router.get(
  '/users/:userId',
  requirePermission('rbac.users.read'),
  validate({ params: staffUserIdParamSchema }),
  adminUsersController.getUser
);

router.post(
  '/users',
  requirePermission('rbac.users.create'),
  validate({ body: createAdminUserSchema }),
  adminUsersController.createUser
);

router.patch(
  '/users/:userId',
  requirePermission('rbac.users.update'),
  validate({ params: staffUserIdParamSchema, body: updateAdminUserSchema }),
  adminUsersController.updateUser
);

router.put(
  '/users/:userId/groups',
  requirePermission('rbac.users.assign_groups'),
  validate({ params: staffUserIdParamSchema, body: assignUserGroupsSchema }),
  adminUsersController.assignGroups
);

router.post(
  '/users/:userId/reset-password',
  requirePermission('rbac.users.reset_password'),
  validate({ params: staffUserIdParamSchema, body: resetAdminPasswordSchema }),
  adminUsersController.resetPassword
);

export const adminUsersRoutes = router;
