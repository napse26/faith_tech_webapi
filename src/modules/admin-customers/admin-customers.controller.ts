import { NextFunction, Request, Response } from 'express';
import { createSuccessResponse } from '../../common/types/api-response';
import { adminCustomersService, AdminAuditActorContext } from './admin-customers.service';

function extractActor(req: Request): AdminAuditActorContext {
  const user = (req as Request & { user?: { userId?: string | number | bigint; email?: string } }).user;
  return {
    adminUserId: user?.userId !== undefined ? BigInt(user.userId) : undefined,
    actorIdentifier: user?.email,
    ipAddress: req.ip,
    userAgent: req.get('user-agent') ?? undefined,
    traceId: req.traceId,
  };
}

export class AdminCustomersController {
  async listCustomers(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await adminCustomersService.listCustomers(
        req.query as unknown as Parameters<typeof adminCustomersService.listCustomers>[0]
      );
      res.status(200).json(createSuccessResponse(data, 'Customers retrieved', req.traceId));
    } catch (error) {
      next(error);
    }
  }

  async getCustomerDetail(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await adminCustomersService.getCustomerDetail(String(req.params.userId));
      res.status(200).json(createSuccessResponse(data, 'Customer profile retrieved', req.traceId));
    } catch (error) {
      next(error);
    }
  }

  async getCustomerActivity(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await adminCustomersService.getCustomerActivity(String(req.params.userId));
      res.status(200).json(createSuccessResponse(data, 'Customer activity retrieved', req.traceId));
    } catch (error) {
      next(error);
    }
  }

  async updateCustomerStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await adminCustomersService.updateCustomerStatus(
        String(req.params.userId),
        req.body,
        extractActor(req)
      );
      res.status(200).json(createSuccessResponse(data, 'Customer status updated', req.traceId));
    } catch (error) {
      next(error);
    }
  }

  async updateCustomerProfile(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await adminCustomersService.updateCustomerProfile(
        String(req.params.userId),
        req.body,
        extractActor(req)
      );
      res.status(200).json(createSuccessResponse(data, 'Customer profile updated', req.traceId));
    } catch (error) {
      next(error);
    }
  }

  async getConsultationDetail(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await adminCustomersService.getCustomerConsultationDetail(
        String(req.params.userId),
        String(req.params.sessionId)
      );
      res.status(200).json(createSuccessResponse(data, 'Consultation detail retrieved', req.traceId));
    } catch (error) {
      next(error);
    }
  }

  async getTicketDetail(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await adminCustomersService.getCustomerTicketDetail(
        String(req.params.userId),
        String(req.params.ticketId)
      );
      res.status(200).json(createSuccessResponse(data, 'Support ticket detail retrieved', req.traceId));
    } catch (error) {
      next(error);
    }
  }

  async revokeAllSessions(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await adminCustomersService.revokeAllCustomerSessions(
        String(req.params.userId),
        req.body.reason,
        extractActor(req)
      );
      res.status(200).json(createSuccessResponse(data, 'Customer sessions revoked', req.traceId));
    } catch (error) {
      next(error);
    }
  }

  async revokeSingleSession(req: Request, res: Response, next: NextFunction) {
    try {
      const reason =
        typeof req.body?.reason === 'string' && req.body.reason.trim().length >= 3
          ? req.body.reason.trim()
          : 'Admin revoked single customer session';
      const data = await adminCustomersService.revokeSingleCustomerSession(
        String(req.params.userId),
        String(req.params.sessionId),
        reason,
        extractActor(req)
      );
      res.status(200).json(createSuccessResponse(data, 'Customer session revoked', req.traceId));
    } catch (error) {
      next(error);
    }
  }

  async listDeletionRequests(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await adminCustomersService.listDeletionRequests(
        req.query as unknown as Parameters<typeof adminCustomersService.listDeletionRequests>[0]
      );
      res.status(200).json(createSuccessResponse(data, 'Deletion requests retrieved', req.traceId));
    } catch (error) {
      next(error);
    }
  }

  async executeDeletion(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await adminCustomersService.executeDeletion(
        String(req.params.id),
        extractActor(req)
      );
      res.status(200).json(createSuccessResponse(data, 'Customer account purged', req.traceId));
    } catch (error) {
      next(error);
    }
  }

  async rejectDeletion(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await adminCustomersService.rejectDeletion(
        String(req.params.id),
        req.body.reason,
        extractActor(req)
      );
      res.status(200).json(createSuccessResponse(data, 'Deletion request rejected', req.traceId));
    } catch (error) {
      next(error);
    }
  }
}

export const adminCustomersController = new AdminCustomersController();
