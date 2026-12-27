import { Request, Response, NextFunction } from 'express';
import { adminAuthService } from './admin-auth.service';
import { createSuccessResponse } from '../../common/types/api-response';

export class AdminAuthController {
  /**
   * POST /api/v1/admin/auth/login
   */
  public login = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await adminAuthService.loginWithPassword(req.body, {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });
      res
        .status(200)
        .json(createSuccessResponse(result, 'Admin login successful', req.traceId));
    } catch (error) {
      next(error);
    }
  };

  /**
   * POST /api/v1/admin/auth/refresh-token
   */
  public refreshToken = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const result = await adminAuthService.refreshToken(
        req.body.refreshToken,
        req.ip,
        req.headers['user-agent']
      );
      res
        .status(200)
        .json(createSuccessResponse(result, 'Admin tokens refreshed successfully', req.traceId));
    } catch (error) {
      next(error);
    }
  };

  /**
   * POST /api/v1/admin/auth/logout
   */
  public logout = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await adminAuthService.logout(req.user!.sessionId, req.user!.userId, {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });
      res
        .status(200)
        .json(createSuccessResponse(null, 'Admin logged out successfully', req.traceId));
    } catch (error) {
      next(error);
    }
  };

  /**
   * GET /api/v1/admin/auth/me
   */
  public getMe = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const profile = await adminAuthService.getMe(req.user!.userId);
      res
        .status(200)
        .json(createSuccessResponse(profile, 'Admin profile retrieved successfully', req.traceId));
    } catch (error) {
      next(error);
    }
  };

  /**
   * POST /api/v1/admin/auth/change-password
   */
  public changePassword = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      await adminAuthService.changePassword(
        req.user!.userId,
        req.body.currentPassword,
        req.body.newPassword,
        req.user!.sessionId,
        {
          ipAddress: req.ip,
          userAgent: req.headers['user-agent'],
        }
      );
      res
        .status(200)
        .json(createSuccessResponse(null, 'Admin password changed successfully', req.traceId));
    } catch (error) {
      next(error);
    }
  };

  /**
   * POST /api/v1/admin/auth/forgot-password
   */
  public forgotPassword = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const result = await adminAuthService.forgotPassword(req.body.email, {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });
      res
        .status(200)
        .json(createSuccessResponse(result, result.message, req.traceId));
    } catch (error) {
      next(error);
    }
  };

  /**
   * POST /api/v1/admin/auth/reset-password
   */
  public resetPassword = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const result = await adminAuthService.resetPassword(
        req.body.token,
        req.body.newPassword,
        {
          ipAddress: req.ip,
          userAgent: req.headers['user-agent'],
        }
      );
      res
        .status(200)
        .json(createSuccessResponse(result, 'Password reset successful', req.traceId));
    } catch (error) {
      next(error);
    }
  };

  /**
   * POST /api/v1/admin/auth/login/verify-2fa
   */
  public verifyTwoFactorLogin = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const result = await adminAuthService.verifyTwoFactorLogin(req.body, {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });
      res
        .status(200)
        .json(createSuccessResponse(result, 'Two-factor verification successful', req.traceId));
    } catch (error) {
      next(error);
    }
  };

  /**
   * POST /api/v1/admin/auth/2fa/setup
   */
  public setupTotp = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await adminAuthService.setupTotp(req.user!.userId, {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });
      res
        .status(200)
        .json(createSuccessResponse(result, 'TOTP setup initiated', req.traceId));
    } catch (error) {
      next(error);
    }
  };

  /**
   * POST /api/v1/admin/auth/2fa/enable
   */
  public enableTotp = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await adminAuthService.enableTotp(req.user!.userId, req.body.code, {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });
      res
        .status(200)
        .json(createSuccessResponse(result, 'TOTP two-factor authentication enabled', req.traceId));
    } catch (error) {
      next(error);
    }
  };

  /**
   * POST /api/v1/admin/auth/2fa/disable
   */
  public disableTotp = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await adminAuthService.disableTotp(
        req.user!.userId,
        req.body.currentPassword,
        req.body.code,
        {
          ipAddress: req.ip,
          userAgent: req.headers['user-agent'],
        }
      );
      res
        .status(200)
        .json(createSuccessResponse(result, 'TOTP two-factor authentication disabled', req.traceId));
    } catch (error) {
      next(error);
    }
  };
}

export const adminAuthController = new AdminAuthController();
