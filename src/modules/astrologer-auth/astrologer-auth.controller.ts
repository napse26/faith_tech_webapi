import { Request, Response, NextFunction } from 'express';
import { astrologerAuthService } from './astrologer-auth.service';
import { createSuccessResponse } from '../../common/types/api-response';

export class AstrologerAuthController {
  /**
   * POST /api/v1/astrologer/auth/register
   */
  public register = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await astrologerAuthService.register(req.body, {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });

      res
        .status(result.isNewRegistration ? 201 : 200)
        .json(
          createSuccessResponse(
            result,
            result.isNewRegistration
              ? 'Astrologer account registered. OTP sent to verify your mobile number.'
              : 'Existing astrologer account found. OTP sent to your registered mobile number.',
            req.traceId
          )
        );
    } catch (error) {
      next(error);
    }
  };

  /**
   * POST /api/v1/astrologer/auth/login
   */
  public login = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await astrologerAuthService.initiateLogin(req.body, {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });

      res
        .status(200)
        .json(
          createSuccessResponse(
            result,
            'OTP sent successfully to your registered mobile number.',
            req.traceId
          )
        );
    } catch (error) {
      next(error);
    }
  };

  /**
   * POST /api/v1/astrologer/auth/verify-otp
   */
  public verifyOtp = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await astrologerAuthService.verifyOtp(req.body, {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });

      res
        .status(200)
        .json(createSuccessResponse(result, 'Login successful', req.traceId));
    } catch (error) {
      next(error);
    }
  };

  /**
   * POST /api/v1/astrologer/auth/resend-otp
   */
  public resendOtp = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await astrologerAuthService.resendOtp(req.body, {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });

      res
        .status(200)
        .json(
          createSuccessResponse(
            result,
            'A new OTP has been sent to your registered mobile number.',
            req.traceId
          )
        );
    } catch (error) {
      next(error);
    }
  };

  /**
   * POST /api/v1/astrologer/auth/refresh-token
   */
  public refreshToken = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const result = await astrologerAuthService.refreshToken(req.body.refreshToken, {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });

      res
        .status(200)
        .json(
          createSuccessResponse(result, 'Tokens refreshed successfully', req.traceId)
        );
    } catch (error) {
      next(error);
    }
  };

  /**
   * POST /api/v1/astrologer/auth/logout
   */
  public logout = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const auth = req.astrologerAuth!;
      await astrologerAuthService.logout(
        auth.sessionId,
        auth.userId,
        auth.astrologerId,
        req.body?.refreshToken,
        {
          ipAddress: req.ip,
          userAgent: req.headers['user-agent'],
        }
      );

      res
        .status(200)
        .json(createSuccessResponse(null, 'Logged out successfully', req.traceId));
    } catch (error) {
      next(error);
    }
  };

  /**
   * GET /api/v1/astrologer/auth/me
   */
  public getMe = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const auth = req.astrologerAuth!;
      const profile = await astrologerAuthService.getProfile(auth.astrologerId);

      res
        .status(200)
        .json(
          createSuccessResponse(
            profile,
            'Astrologer profile retrieved successfully',
            req.traceId
          )
        );
    } catch (error) {
      next(error);
    }
  };
}

export const astrologerAuthController = new AstrologerAuthController();
