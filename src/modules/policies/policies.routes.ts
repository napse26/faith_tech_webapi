import { NextFunction, Request, Response, Router } from 'express';
import { authenticateAdmin, requirePermission } from '../../common/middleware/auth.middleware';
import { auditAdminWrites } from '../../common/middleware/admin-audit.middleware';
import { validate } from '../../common/middleware/validate';
import { createSuccessResponse } from '../../common/types/api-response';
import { policiesService, upsertPolicySchema } from './policies.service';

function extractActor(req: Request) {
  const user = (req as Request & { user?: { userId?: string | number | bigint; email?: string } }).user;
  return {
    adminUserId: user?.userId !== undefined ? BigInt(user.userId) : undefined,
    actorIdentifier: user?.email,
    ipAddress: req.ip,
    userAgent: req.get('user-agent') ?? undefined,
    traceId: req.traceId,
  };
}

// Public routes for Customer & Astrologer mobile apps
export const publicPoliciesRoutes = Router();

publicPoliciesRoutes.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const audience = typeof req.query.audience === 'string' ? req.query.audience : undefined;
    const items = await policiesService.listPublicPolicies(audience);
    res.status(200).json(createSuccessResponse({ items }, 'Policies retrieved', req.traceId));
  } catch (error) {
    next(error);
  }
});

publicPoliciesRoutes.get('/:slug', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const policy = await policiesService.getPublicPolicyBySlug(String(req.params.slug));
    res.status(200).json(createSuccessResponse(policy, 'Policy retrieved', req.traceId));
  } catch (error) {
    next(error);
  }
});

// Admin CMS routes
export const adminPoliciesRoutes = Router();

adminPoliciesRoutes.use(authenticateAdmin, auditAdminWrites('policies'));

adminPoliciesRoutes.get(
  '/',
  requirePermission('settings.read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const items = await policiesService.listAdminPolicies();
      res.status(200).json(createSuccessResponse({ items }, 'Admin policies retrieved', req.traceId));
    } catch (error) {
      next(error);
    }
  }
);

adminPoliciesRoutes.put(
  '/:slug',
  requirePermission('settings.update'),
  validate({ body: upsertPolicySchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const policy = await policiesService.upsertAdminPolicy(
        String(req.params.slug),
        req.body,
        extractActor(req)
      );
      res.status(200).json(createSuccessResponse(policy, 'Policy saved', req.traceId));
    } catch (error) {
      next(error);
    }
  }
);

adminPoliciesRoutes.delete(
  '/:slug',
  requirePermission('settings.update'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await policiesService.deleteAdminPolicy(
        String(req.params.slug),
        extractActor(req)
      );
      res.status(200).json(createSuccessResponse(result, 'Policy deleted', req.traceId));
    } catch (error) {
      next(error);
    }
  }
);
