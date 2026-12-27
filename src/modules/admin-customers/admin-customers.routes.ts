import { Router } from 'express';
import { authenticateAdmin, requirePermission } from '../../common/middleware/auth.middleware';
import { auditAdminWrites } from '../../common/middleware/admin-audit.middleware';
import { validate } from '../../common/middleware/validate';
import { adminCustomersController } from './admin-customers.controller';
import {
  listCustomersQuerySchema,
  listDeletionRequestsQuerySchema,
  rejectDeletionSchema,
  revokeSessionsSchema,
  updateCustomerProfileSchema,
  updateCustomerStatusSchema,
} from './admin-customers.schemas';

const router = Router();

router.use(authenticateAdmin, auditAdminWrites('customers'));

// Deletion queue routes MUST precede /:userId so "deletion-requests" is not matched as :userId
router.get(
  '/deletion-requests',
  requirePermission('customers.read'),
  validate({ query: listDeletionRequestsQuerySchema }),
  adminCustomersController.listDeletionRequests
);

router.post(
  '/deletion-requests/:id/execute',
  requirePermission('customers.block'),
  adminCustomersController.executeDeletion
);

router.post(
  '/deletion-requests/:id/reject',
  requirePermission('customers.block'),
  validate({ body: rejectDeletionSchema }),
  adminCustomersController.rejectDeletion
);

router.get(
  '/',
  requirePermission('customers.read'),
  validate({ query: listCustomersQuerySchema }),
  adminCustomersController.listCustomers
);

router.get(
  '/:userId',
  requirePermission('customers.read'),
  adminCustomersController.getCustomerDetail
);

router.get(
  '/:userId/activity',
  requirePermission('customers.read'),
  adminCustomersController.getCustomerActivity
);

router.get(
  '/:userId/consultations/:sessionId',
  requirePermission('customers.read'),
  adminCustomersController.getConsultationDetail
);

router.get(
  '/:userId/tickets/:ticketId',
  requirePermission('customers.read'),
  adminCustomersController.getTicketDetail
);

router.patch(
  '/:userId/status',
  requirePermission('customers.block'),
  validate({ body: updateCustomerStatusSchema }),
  adminCustomersController.updateCustomerStatus
);

router.patch(
  '/:userId/profile',
  requirePermission('customers.block'),
  validate({ body: updateCustomerProfileSchema }),
  adminCustomersController.updateCustomerProfile
);

router.post(
  '/:userId/sessions/revoke-all',
  requirePermission('customers.block'),
  validate({ body: revokeSessionsSchema }),
  adminCustomersController.revokeAllSessions
);

router.delete(
  '/:userId/sessions/:sessionId',
  requirePermission('customers.block'),
  adminCustomersController.revokeSingleSession
);

export const adminCustomersRoutes = router;
