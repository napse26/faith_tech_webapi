import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/database';
import { authenticateAdmin, requirePermission } from '../../common/middleware/auth.middleware';
import { auditAdminWrites } from '../../common/middleware/admin-audit.middleware';
import { validate } from '../../common/middleware/validate';
import { createSuccessResponse } from '../../common/types/api-response';
import { pushNotificationService } from './push-notification.service';

const broadcastSchema = z.object({
  title: z.string().trim().min(2).max(120),
  body: z.string().trim().min(2).max(500),
  audience: z.enum(['ALL_CUSTOMERS', 'ALL_ASTROLOGERS', 'ALL_USERS']).default('ALL_CUSTOMERS'),
  deepLink: z.string().trim().max(200).optional(),
});

const router = Router();
router.use(authenticateAdmin, auditAdminWrites('notifications'));

router.get(
  '/broadcasts',
  requirePermission('notifications.read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const logs = await prisma.admin_audit_logs.findMany({
        where: { module: 'notifications', action: 'notifications.broadcast_sent' },
        orderBy: { created_at: 'desc' },
        take: 30,
      });

      const items = logs.map((l) => {
        const after = (l.after_json ?? {}) as Record<string, unknown>;
        return {
          id: l.audit_id,
          title: String(after.title ?? ''),
          body: String(after.body ?? ''),
          audience: String(after.audience ?? 'ALL_CUSTOMERS'),
          sentCount: Number(after.sent ?? 0),
          failedCount: Number(after.failed ?? 0),
          sentBy: l.actor_identifier ?? 'Admin',
          createdAt: l.created_at.toISOString(),
        };
      });

      res.status(200).json(
        createSuccessResponse(
          {
            fcmConfigured: pushNotificationService.isConfigured(),
            items,
          },
          'Broadcast history retrieved',
          req.traceId
        )
      );
    } catch (error) {
      next(error);
    }
  }
);

router.post(
  '/broadcasts',
  requirePermission('notifications.send'),
  validate({ body: broadcastSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { title, body, audience, deepLink } = req.body as z.infer<typeof broadcastSchema>;

      let targetUserIds: bigint[] = [];
      if (audience === 'ALL_ASTROLOGERS') {
        const astros = await prisma.astrologers.findMany({
          where: { onboarding_status: 'LIVE' },
          select: { user_id: true },
        });
        targetUserIds = astros.map((a) => a.user_id);
      } else if (audience === 'ALL_CUSTOMERS') {
        const custs = await prisma.users.findMany({
          where: {
            status: 'ACTIVE',
            admin_details: { is: null },
            astrologers_astrologers_user_idTousers: { is: null },
          },
          select: { user_id: true },
        });
        targetUserIds = custs.map((c) => c.user_id);
      } else {
        const all = await prisma.users.findMany({
          where: { status: 'ACTIVE', admin_details: { is: null } },
          select: { user_id: true },
        });
        targetUserIds = all.map((u) => u.user_id);
      }

      const result = await pushNotificationService.sendToUsers(targetUserIds, {
        title,
        body,
        channelId: 'alerts',
        priority: 'normal',
        data: {
          type: 'ADMIN_BROADCAST',
          ...(deepLink ? { deepLink } : {}),
        },
      });

      res.status(200).json(
        createSuccessResponse(
          {
            title,
            body,
            audience,
            targetedUsers: targetUserIds.length,
            ...result,
          },
          'Broadcast dispatched',
          req.traceId
        )
      );
    } catch (error) {
      next(error);
    }
  }
);

export const adminNotificationsRoutes = router;
