import { Router, Request, Response, NextFunction } from 'express';
import {
  authenticateAdmin,
  requireAnyPermission,
  requirePermission,
} from '../../common/middleware/auth.middleware';
import { validate } from '../../common/middleware/validate';
import {
  auditIdParamSchema,
  listAuditLogsQuerySchema,
} from './admin-audit-query.schemas';
import { adminAuditQueryService } from './admin-audit-query.service';

const router = Router();

router.use(authenticateAdmin);

router.get(
  '/',
  requireAnyPermission('audit_logs.read.all', 'audit_logs.read.scoped'),
  validate({ query: listAuditLogsQuerySchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await adminAuditQueryService.listAuditLogs(req, req.query as any);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/export',
  requirePermission('audit_logs.export'),
  requireAnyPermission('audit_logs.read.all', 'audit_logs.read.scoped'),
  validate({ query: listAuditLogsQuerySchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      await adminAuditQueryService.streamAuditLogsCsv(req, res, req.query as any);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/:auditId',
  requireAnyPermission('audit_logs.read.all', 'audit_logs.read.scoped'),
  validate({ params: auditIdParamSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await adminAuditQueryService.getAuditLogDetail(
        req,
        String(req.params.auditId)
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

export const adminAuditRoutes = router;
