import { Request, Response, NextFunction } from 'express';
import { adminGroupsService } from './admin-groups.service';

export const adminGroupsController = {
  async listPermissions(_req: Request, res: Response, next: NextFunction) {
    try {
      const data = await adminGroupsService.listPermissionsGrouped();
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async listGroups(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await adminGroupsService.listGroups(req.query as any);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async getGroup(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await adminGroupsService.getGroupById(String(req.params.groupId));
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async createGroup(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await adminGroupsService.createGroup(req, req.body);
      req.adminAuditRecorded = true;
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async updateGroup(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await adminGroupsService.updateGroup(
        req,
        String(req.params.groupId),
        req.body
      );
      req.adminAuditRecorded = true;
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async replaceGroupPermissions(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await adminGroupsService.replaceGroupPermissions(
        req,
        String(req.params.groupId),
        req.body.permissionKeys
      );
      req.adminAuditRecorded = true;
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async deleteGroup(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await adminGroupsService.deleteGroup(req, String(req.params.groupId));
      req.adminAuditRecorded = true;
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
};
