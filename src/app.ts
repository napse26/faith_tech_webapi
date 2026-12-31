import path from 'path';
import express, { Express, Request, Response, NextFunction } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import swaggerUi from 'swagger-ui-express';
import { requestIdMiddleware } from './common/middleware/request-id';
import { compressionMiddleware } from './common/middleware/compression';
import { errorHandler } from './common/middleware/error-handler';
import { globalLimiter } from './common/middleware/rate-limiter';
import { prisma } from './config/database';
import { createSuccessResponse, createErrorResponse } from './common/types/api-response';
import openapiSpec from './docs/openapi.json';

// Route imports
import { authRoutes } from './modules/auth/auth.routes';
import { astrologerAuthRoutes } from './modules/astrologer-auth/astrologer-auth.routes';
import { adminAuthRoutes } from './modules/admin-auth/admin-auth.routes';
import { adminRbacRoutes } from './modules/admin-rbac/admin-groups.routes';
import { adminUsersRoutes } from './modules/admin-rbac/admin-users.routes';
import { adminAuditRoutes } from './modules/audit/admin-audit.routes';
import { profileRoutes } from './modules/profiles/profile.routes';
import { birthDetailsRoutes } from './modules/birth-details/birth-details.routes';
import { userRoutes } from './modules/users/user.routes';
import { customerRoutes } from './modules/customer/customer.routes';
import { customerV1Router } from './modules/customer/customer-feature.routes';
import { adminCustomersRoutes } from './modules/admin-customers/admin-customers.routes';
import { adminDashboardRoutes } from './modules/admin-dashboard/admin-dashboard.routes';
import { adminPoliciesRoutes, publicPoliciesRoutes } from './modules/policies/policies.routes';
import { adminNotificationsRoutes } from './modules/notifications/admin-notifications.routes';
import { astrologerRoutes } from './modules/astrologers/astrologer.routes';
import { adminAstrologerRoutes } from './modules/astrologers/admin-astrologer.routes';
import { poojaRoutes } from './modules/poojas/pooja.routes';
import { poojaBookingRoutes } from './modules/poojas/pooja-booking.routes';
import { adminPoojaRoutes } from './modules/poojas/admin-pooja.routes';
import { adminPoojaBookingRoutes } from './modules/poojas/admin-pooja-booking.routes';
import { faqRoutes } from './modules/faqs/faq.routes';
import { adminFaqRoutes } from './modules/faqs/admin-faq.routes';
import {
  adminPoojaCategoryRoutes,
  adminPriestRoutes,
} from './modules/poojas/admin-pooja-masters.routes';
import { adminPoojaPresetsRoutes } from './modules/poojas/admin-pooja-presets.routes';
import { adminPoojaReviewRoutes } from './modules/poojas/admin-pooja-reviews.routes';
import { reviewRoutes } from './modules/reviews/review.routes';
import { walletRoutes } from './modules/wallet/wallet.routes';
import { paymentRoutes } from './modules/payments/payment.routes';
import { consultationBillingRoutes } from './modules/billing/billing.routes';
import { adminWalletRoutes } from './modules/admin-wallet/admin-wallet.routes';
import { adminFinanceRoutes } from './modules/admin-wallet/admin-finance.routes';
import { chatRoutes } from './modules/chat/chat.routes';
import { astrologerChatRoutes } from './modules/chat/astrologer-chat.routes';
import { adminChatRoutes } from './modules/chat/admin-chat.routes';
import { astrologerPresenceRoutes } from './modules/astrologer-presence/routes/astrologer-presence.routes';
import { customerPresenceRoutes } from './modules/astrologer-presence/routes/customer-presence.routes';
import { adminPresenceRoutes } from './modules/astrologer-presence/routes/admin-presence.routes';
import { astrologerPricingRoutes } from './modules/astrologer-pricing/routes/astrologer-pricing.routes';
import { adminPricingRoutes } from './modules/astrologer-pricing/routes/admin-pricing.routes';
import { customerPricingRoutes } from './modules/astrologer-pricing/routes/customer-pricing.routes';
import { refundRoutes } from './modules/refunds/routes/refund.routes';
import { bookingCancelRoutes } from './modules/refunds/routes/booking-cancel.routes';
import { adminRefundRoutes } from './modules/refunds/routes/admin-refund.routes';
import { mastersRoutes, partnerRoutes } from './modules/partner/partner.routes';
import { callSignalingRoutes } from './modules/calls/calls.routes';
import { env } from './config/env';
import { isRedisAvailable } from './config/redis';

// Ensure BigInt values serialize cleanly to JSON
(BigInt.prototype as any).toJSON = function () {
  return Number(this);
};

export function createApp(): Express {
  const app = express();

  // Trust reverse proxies (Nginx, AWS ALB, Cloudflare) on deployed servers
  app.set('trust proxy', 1);

  // Basic security and request parsing
  app.use(
    helmet({
      contentSecurityPolicy: false, // Disables Helmet CSP so Swagger UI and HTTP IP deployments load reliably
      crossOriginResourcePolicy: { policy: 'cross-origin' }
    })
  );
  const corsAllowlist = [
    env.FRONTEND_ASTROLOGER_URL,
    env.FRONTEND_CUSTOMER_URL,
    env.FRONTEND_ADMIN_URL
  ]
    .flatMap((u) => (u ? u.split(',') : []))
    .map((u) => u.trim())
    .filter((u): u is string => Boolean(u));

  app.use(
    cors({
      origin:
        corsAllowlist.length > 0 && env.NODE_ENV === 'production'
          ? (origin, callback) => {
              if (!origin || corsAllowlist.includes(origin)) {
                callback(null, true);
              } else {
                callback(null, false);
              }
            }
          : true,
      credentials: true
    })
  );
  app.use(
    express.json({
      limit: '15mb',
      verify: (req: Request & { rawBody?: Buffer }, _res, buf) => {
        req.rawBody = buf;
      }
    })
  );
  app.use(express.urlencoded({ extended: true, limit: '15mb' }));
  app.use('/uploads', express.static(path.resolve(process.cwd(), 'uploads')));

  // Request correlation / trace ID & gzip JSON response compression
  app.use(requestIdMiddleware);
  app.use(compressionMiddleware);

  // Root route: Redirect browsers to Swagger UI documentation, return API info for JSON clients
  app.get('/', (req: Request, res: Response) => {
    if (req.accepts('html')) {
      return res.redirect('/api/docs/');
    }
    return res.status(200).json(
      createSuccessResponse(
        {
          name: 'DharmaDarshan Astrology & Customer Management API',
          version: '1.0.0',
          docs: '/api/docs/',
          health: '/health',
          ready: '/ready',
          status: 'DEPLOYED_LATEST'
        },
        'Welcome to FaithTech DharmaDarshan API',
        req.traceId
      )
    );
  });

  // Health check & readiness probes (unthrottled)
  app.get('/health', (req: Request, res: Response) => {
    res.status(200).json(
      createSuccessResponse(
        {
          status: 'UP',
          uptime: process.uptime(),
          timestamp: new Date().toISOString(),
          version: '1.0.0',
          deployment: 'LATEST'
        },
        'Service is healthy',
        req.traceId
      )
    );
  });

  app.get('/ready', async (req: Request, res: Response) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.status(200).json(
        createSuccessResponse(
          {
            database: 'CONNECTED',
            redis: isRedisAvailable() ? 'CONNECTED' : 'DEGRADED',
            status: 'READY'
          },
          'Service and database are ready',
          req.traceId
        )
      );
    } catch (error) {
      res.status(503).json(
        createErrorResponse(
          'Service not ready: Database connection failed',
          [{ code: 'DATABASE_UNAVAILABLE', message: 'Unable to reach PostgreSQL database' }],
          req.traceId
        )
      );
    }
  });

  // Swagger Documentation Options
  const swaggerUiOptions: swaggerUi.SwaggerOptions = {
    swaggerOptions: {
      persistAuthorization: true,
      displayRequestDuration: true,
      tryItOutEnabled: true, // Enables Try It Out by default so parameters and body inputs are editable immediately
      filter: true
    },
    customSiteTitle: 'DharmaDarshan API Documentation'
  };

  // Swagger Documentation aliases & trailing slash handlers
  app.get(['/docs', '/swagger'], (req: Request, res: Response) => {
    res.redirect('/api/docs/');
  });

  // Swagger Documentation
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openapiSpec, swaggerUiOptions));
  app.get('/api/docs.json', (req: Request, res: Response) => {
    res.json(openapiSpec);
  });

  // Global rate limiter applied to API endpoints
  app.use('/api', globalLimiter);

  // Mount versioned module routes
  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/astrologer/auth', astrologerAuthRoutes);
  app.use('/api/v1/admin/auth', adminAuthRoutes);
  app.use('/api/v1/admin', adminRbacRoutes);
  app.use('/api/v1/admin', adminUsersRoutes);
  app.use('/api/v1/admin/audit-logs', adminAuditRoutes);
  app.use('/api/v1/customer', customerV1Router);
  app.use('/api/v1/customers', customerV1Router);
  app.use('/api/v1/customers/me', customerRoutes);
  app.use('/api/v1/users', profileRoutes);
  app.use('/api/v1/users', birthDetailsRoutes);
  app.use('/api/v1/users', userRoutes);
  app.use('/api/v1/astrologer/presence', astrologerPresenceRoutes);
  app.use('/api/v1/astrologer/pricing', astrologerPricingRoutes);
  app.use('/api/v1/admin/pricing', adminPricingRoutes);
  app.use('/api/v1/astrologers', customerPresenceRoutes);
  app.use('/api/v1/astrologers', customerPricingRoutes);
  app.use('/api/v1/astrologers', astrologerRoutes);
  app.use('/api/v1/admin/astrologers', adminPresenceRoutes);
  app.use('/api/v1/admin/astrologers', adminAstrologerRoutes);
  app.use('/api/v1/admin/customers', adminCustomersRoutes);
  app.use('/api/v1/admin/dashboard', adminDashboardRoutes);
  app.use('/api/v1/admin/policies', adminPoliciesRoutes);
  app.use('/api/v1/policies', publicPoliciesRoutes);
  app.use('/api/v1/admin/notifications', adminNotificationsRoutes);
  app.use('/api/v1/poojas', poojaRoutes);
  app.use('/api/v1/pooja-bookings', poojaBookingRoutes);
  app.use('/api/v1/bookings', bookingCancelRoutes);
  app.use('/api/v1/refunds', refundRoutes);
  app.use('/api/v1/admin/refunds', adminRefundRoutes);
  app.use('/api/v1/admin/poojas/presets', adminPoojaPresetsRoutes);
  app.use('/api/v1/admin/poojas', adminPoojaRoutes);
  app.use('/api/v1/admin/pooja-bookings', adminPoojaBookingRoutes);
  app.use('/api/v1/faqs', faqRoutes);
  app.use('/api/v1/admin/faqs', adminFaqRoutes);
  app.use('/api/v1/admin/pooja-categories', adminPoojaCategoryRoutes);
  app.use('/api/v1/admin/pooja-reviews', adminPoojaReviewRoutes);
  app.use('/api/v1/admin/priests', adminPriestRoutes);
  app.use('/api/v1', reviewRoutes);
  app.use('/api/v1/wallet', walletRoutes);
  app.use('/api/v1/payments', paymentRoutes);
  app.use('/api/v1/consultations', consultationBillingRoutes);
  app.use('/api/v1/admin', adminWalletRoutes);
  app.use('/api/v1/admin', adminFinanceRoutes);
  app.use('/api/v1/chat', chatRoutes);
  app.use('/api/v1/astrologer/chat', astrologerChatRoutes);
  app.use('/api/v1/admin/chat', adminChatRoutes);
  app.use('/api/v1/masters', mastersRoutes);
  app.use('/api/v1/partner', partnerRoutes);
  app.use('/api/v1/calls', callSignalingRoutes);

  // Catch-all 404 handler
  app.use((req: Request, res: Response) => {
    res.status(404).json(
      createErrorResponse(
        `Endpoint ${req.method} ${req.originalUrl} not found`,
        [{ code: 'ROUTE_NOT_FOUND', message: 'The requested route does not exist' }],
        req.traceId
      )
    );
  });

  // Centralized Error Handler
  app.use(errorHandler);

  return app;
}

export const app = createApp();
