import { Router, Request, Response, NextFunction } from 'express';
import { authenticateAdmin } from '../../common/middleware/auth.middleware';
import { validate } from '../../common/middleware/validate';
import { chatService } from './chat.service';
import { chatBillingService } from './chat-billing.service';
import { adminRefundChatSessionSchema } from './chat.schemas';
import { createSuccessResponse } from '../../common/types/api-response';

const router = Router();

router.use(authenticateAdmin);

// 1. Search / list chat sessions across platform
router.get('/sessions', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const page = req.query.page ? parseInt(String(req.query.page), 10) : 1;
    const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : 20;
    const status = req.query.status ? String(req.query.status) : undefined;
    const customerUserId = req.query.customerUserId ? parseInt(String(req.query.customerUserId), 10) : undefined;
    const astrologerId = req.query.astrologerId ? parseInt(String(req.query.astrologerId), 10) : undefined;

    const result = await chatService.adminListSessions({
      page,
      limit,
      status,
      customerUserId,
      astrologerId
    });
    res.status(200).json(createSuccessResponse(result, 'Admin chat sessions retrieved successfully', req.traceId));
  } catch (error) {
    next(error);
  }
});

// 2. Inspect session timeline, billing intervals & audit events
router.get('/sessions/:sessionId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await chatService.adminGetSessionDetails(String(req.params.sessionId));
    res.status(200).json(createSuccessResponse(result, 'Admin chat session details retrieved', req.traceId));
  } catch (error) {
    next(error);
  }
});

// 3. Audited access to message content (requires ?reason=...)
router.get('/sessions/:sessionId/messages', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const reason = String(req.query.reason || '');
    const result = await chatService.adminGetSessionMessages(req.user!.userId, String(req.params.sessionId), reason);
    res.status(200).json(createSuccessResponse(result, 'Audited chat messages retrieved', req.traceId));
  } catch (error) {
    next(error);
  }
});

// 4. Force-end active session with final billing reconciliation
router.post('/sessions/:sessionId/end', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const reason = req.body?.reason ? String(req.body.reason) : 'ADMIN_FORCE_ENDED';
    const result = await chatService.adminForceEndSession(req.user!.userId, String(req.params.sessionId), reason);
    res.status(200).json(createSuccessResponse(result, 'Chat session force-ended by admin', req.traceId));
  } catch (error) {
    next(error);
  }
});

// 5. BILL-012 / ADM-003 / ADM-004: Idempotent admin chat refund with permission & audit trail
router.post(
  '/sessions/:sessionId/refund',
  validate({ body: adminRefundChatSessionSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const roles = req.user?.roles || (req.user?.role ? [req.user.role] : []);
      const result = await chatService.adminRefundSession(
        req.user!.userId,
        roles,
        String(req.params.sessionId),
        req.body
      );
      res.status(200).json(createSuccessResponse(result, 'Admin chat refund processed', req.traceId));
    } catch (error) {
      next(error);
    }
  }
);

// 6. BILL-018: Billing ledger vs session total reconciliation check
router.get('/reconciliation', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const sessionId = req.query.sessionId ? String(req.query.sessionId) : undefined;
    const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : 100;
    const result = await chatBillingService.reconcileSessionBilling(sessionId, limit);
    res.status(200).json(createSuccessResponse(result, 'Chat billing reconciliation completed', req.traceId));
  } catch (error) {
    next(error);
  }
});

export const adminChatRoutes = router;
