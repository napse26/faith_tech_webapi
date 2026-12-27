import { Request, Response, NextFunction } from 'express';
import { adminUsersService } from './admin-users.service';

export const adminUsersController = {
  async listUsers(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await adminUsersService.listAdminUsers(req.query as any);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async getUser(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await adminUsersService.getAdminUserById(
        BigInt(String(req.params.userId))
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async createUser(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await adminUsersService.createAdminUser(req, req.body);
      req.adminAuditRecorded = true;
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async updateUser(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await adminUsersService.updateAdminUser(
        req,
        BigInt(String(req.params.userId)),
        req.body
      );
      req.adminAuditRecorded = true;
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async assignGroups(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await adminUsersService.assignUserGroups(
        req,
        BigInt(String(req.params.userId)),
        req.body.groupIds
      );
      req.adminAuditRecorded = true;
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async resetPassword(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await adminUsersService.resetAdminPassword(
        req,
        BigInt(String(req.params.userId)),
        req.body.newPassword
      );
      req.adminAuditRecorded = true;
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
};
