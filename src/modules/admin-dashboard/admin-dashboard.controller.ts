import { NextFunction, Request, Response } from 'express';
import { createSuccessResponse } from '../../common/types/api-response';
import { adminDashboardService } from './admin-dashboard.service';

export class AdminDashboardController {
  async getOverview(req: Request, res: Response, next: NextFunction) {
    try {
      const range = typeof req.query.range === 'string' ? req.query.range : '30d';
      const data = await adminDashboardService.getOverview(range);
      res.status(200).json(createSuccessResponse(data, 'Dashboard overview retrieved', req.traceId));
    } catch (error) {
      next(error);
    }
  }

  async getRevenue(req: Request, res: Response, next: NextFunction) {
    try {
      const range = typeof req.query.range === 'string' ? req.query.range : '30d';
      const data = await adminDashboardService.getRevenueSeries(range);
      res.status(200).json(createSuccessResponse(data, 'Dashboard revenue series retrieved', req.traceId));
    } catch (error) {
      next(error);
    }
  }

  async getPendingActions(req: Request, res: Response, next: NextFunction) {
    try {
      const perms = new Set(
        ((req as Request & { adminPermissions?: string[] }).adminPermissions ?? [])
      );
      const hasAny = (keys: string[]) => perms.size === 0 || keys.some((k) => perms.has(k));
      const raw = await adminDashboardService.getPendingActions();
      const data = {
        onboardingPending: hasAny(['astrologers.read']) ? raw.onboardingPending : 0,
        kycPending: hasAny(['kyc.read', 'kyc.verify']) ? raw.kycPending : 0,
        kycOverdue24h: hasAny(['kyc.read', 'kyc.verify']) ? raw.kycOverdue24h : 0,
        pricingPending: hasAny(['pricing.read', 'pricing.approve']) ? raw.pricingPending : 0,
        refundsPending: hasAny(['refunds.read', 'wallets.refunds.review']) ? raw.refundsPending : 0,
        withdrawalsPending: hasAny(['payouts.read']) ? raw.withdrawalsPending : 0,
        ticketsOpen: hasAny(['support.read', 'tickets.read']) ? raw.ticketsOpen : 0,
        deletionsPending: hasAny(['customers.read']) ? raw.deletionsPending : 0,
        poojasUnassigned: hasAny(['pooja_bookings.read']) ? raw.poojasUnassigned : 0,
      };
      res.status(200).json(createSuccessResponse(data, 'Pending actions retrieved', req.traceId));
    } catch (error) {
      next(error);
    }
  }

  async getInsights(req: Request, res: Response, next: NextFunction) {
    try {
      const range = typeof req.query.range === 'string' ? req.query.range : '30d';
      const perms = new Set(
        ((req as Request & { adminPermissions?: string[] }).adminPermissions ?? [])
      );
      const hasAny = (keys: string[]) => perms.size === 0 || keys.some((k) => perms.has(k));
      const raw = await adminDashboardService.getInsights(range);
      const data = {
        topAstrologers: hasAny(['astrologers.read']) ? raw.topAstrologers : [],
        topPoojas: hasAny(['poojas.read']) ? raw.topPoojas : [],
        recentAudits: hasAny(['audit_logs.read.all', 'audit_logs.read.scoped'])
          ? raw.recentAudits
          : [],
      };
      res.status(200).json(createSuccessResponse(data, 'Dashboard insights retrieved', req.traceId));
    } catch (error) {
      next(error);
    }
  }
}

export const adminDashboardController = new AdminDashboardController();
