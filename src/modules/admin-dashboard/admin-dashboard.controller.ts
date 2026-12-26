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
      const data = await adminDashboardService.getPendingActions();
      res.status(200).json(createSuccessResponse(data, 'Pending actions retrieved', req.traceId));
    } catch (error) {
      next(error);
    }
  }

  async getInsights(req: Request, res: Response, next: NextFunction) {
    try {
      const range = typeof req.query.range === 'string' ? req.query.range : '30d';
      const data = await adminDashboardService.getInsights(range);
      res.status(200).json(createSuccessResponse(data, 'Dashboard insights retrieved', req.traceId));
    } catch (error) {
      next(error);
    }
  }
}

export const adminDashboardController = new AdminDashboardController();
