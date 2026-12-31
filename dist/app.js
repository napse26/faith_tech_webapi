"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.app = void 0;
exports.createApp = createApp;
const path_1 = __importDefault(require("path"));
const express_1 = __importDefault(require("express"));
const helmet_1 = __importDefault(require("helmet"));
const cors_1 = __importDefault(require("cors"));
const swagger_ui_express_1 = __importDefault(require("swagger-ui-express"));
const request_id_1 = require("./common/middleware/request-id");
const compression_1 = require("./common/middleware/compression");
const error_handler_1 = require("./common/middleware/error-handler");
const rate_limiter_1 = require("./common/middleware/rate-limiter");
const database_1 = require("./config/database");
const api_response_1 = require("./common/types/api-response");
const openapi_json_1 = __importDefault(require("./docs/openapi.json"));
// Route imports
const auth_routes_1 = require("./modules/auth/auth.routes");
const astrologer_auth_routes_1 = require("./modules/astrologer-auth/astrologer-auth.routes");
const admin_auth_routes_1 = require("./modules/admin-auth/admin-auth.routes");
const admin_groups_routes_1 = require("./modules/admin-rbac/admin-groups.routes");
const admin_users_routes_1 = require("./modules/admin-rbac/admin-users.routes");
const admin_audit_routes_1 = require("./modules/audit/admin-audit.routes");
const profile_routes_1 = require("./modules/profiles/profile.routes");
const birth_details_routes_1 = require("./modules/birth-details/birth-details.routes");
const user_routes_1 = require("./modules/users/user.routes");
const customer_routes_1 = require("./modules/customer/customer.routes");
const customer_feature_routes_1 = require("./modules/customer/customer-feature.routes");
const admin_customers_routes_1 = require("./modules/admin-customers/admin-customers.routes");
const admin_dashboard_routes_1 = require("./modules/admin-dashboard/admin-dashboard.routes");
const policies_routes_1 = require("./modules/policies/policies.routes");
const admin_notifications_routes_1 = require("./modules/notifications/admin-notifications.routes");
const astrologer_routes_1 = require("./modules/astrologers/astrologer.routes");
const admin_astrologer_routes_1 = require("./modules/astrologers/admin-astrologer.routes");
const pooja_routes_1 = require("./modules/poojas/pooja.routes");
const pooja_booking_routes_1 = require("./modules/poojas/pooja-booking.routes");
const admin_pooja_routes_1 = require("./modules/poojas/admin-pooja.routes");
const admin_pooja_booking_routes_1 = require("./modules/poojas/admin-pooja-booking.routes");
const faq_routes_1 = require("./modules/faqs/faq.routes");
const admin_faq_routes_1 = require("./modules/faqs/admin-faq.routes");
const admin_pooja_masters_routes_1 = require("./modules/poojas/admin-pooja-masters.routes");
const admin_pooja_presets_routes_1 = require("./modules/poojas/admin-pooja-presets.routes");
const admin_pooja_reviews_routes_1 = require("./modules/poojas/admin-pooja-reviews.routes");
const review_routes_1 = require("./modules/reviews/review.routes");
const wallet_routes_1 = require("./modules/wallet/wallet.routes");
const payment_routes_1 = require("./modules/payments/payment.routes");
const billing_routes_1 = require("./modules/billing/billing.routes");
const admin_wallet_routes_1 = require("./modules/admin-wallet/admin-wallet.routes");
const admin_finance_routes_1 = require("./modules/admin-wallet/admin-finance.routes");
const chat_routes_1 = require("./modules/chat/chat.routes");
const astrologer_chat_routes_1 = require("./modules/chat/astrologer-chat.routes");
const admin_chat_routes_1 = require("./modules/chat/admin-chat.routes");
const astrologer_presence_routes_1 = require("./modules/astrologer-presence/routes/astrologer-presence.routes");
const customer_presence_routes_1 = require("./modules/astrologer-presence/routes/customer-presence.routes");
const admin_presence_routes_1 = require("./modules/astrologer-presence/routes/admin-presence.routes");
const astrologer_pricing_routes_1 = require("./modules/astrologer-pricing/routes/astrologer-pricing.routes");
const admin_pricing_routes_1 = require("./modules/astrologer-pricing/routes/admin-pricing.routes");
const customer_pricing_routes_1 = require("./modules/astrologer-pricing/routes/customer-pricing.routes");
const refund_routes_1 = require("./modules/refunds/routes/refund.routes");
const booking_cancel_routes_1 = require("./modules/refunds/routes/booking-cancel.routes");
const admin_refund_routes_1 = require("./modules/refunds/routes/admin-refund.routes");
const partner_routes_1 = require("./modules/partner/partner.routes");
const calls_routes_1 = require("./modules/calls/calls.routes");
const env_1 = require("./config/env");
const redis_1 = require("./config/redis");
// Ensure BigInt values serialize cleanly to JSON
BigInt.prototype.toJSON = function () {
    return Number(this);
};
function createApp() {
    const app = (0, express_1.default)();
    // Trust reverse proxies (Nginx, AWS ALB, Cloudflare) on deployed servers
    app.set('trust proxy', 1);
    // Basic security and request parsing
    app.use((0, helmet_1.default)({
        contentSecurityPolicy: false, // Disables Helmet CSP so Swagger UI and HTTP IP deployments load reliably
        crossOriginResourcePolicy: { policy: 'cross-origin' }
    }));
    const corsAllowlist = [
        env_1.env.FRONTEND_ASTROLOGER_URL,
        env_1.env.FRONTEND_CUSTOMER_URL,
        env_1.env.FRONTEND_ADMIN_URL
    ]
        .flatMap((u) => (u ? u.split(',') : []))
        .map((u) => u.trim())
        .filter((u) => Boolean(u));
    app.use((0, cors_1.default)({
        origin: corsAllowlist.length > 0 && env_1.env.NODE_ENV === 'production'
            ? (origin, callback) => {
                if (!origin || corsAllowlist.includes(origin)) {
                    callback(null, true);
                }
                else {
                    callback(null, false);
                }
            }
            : true,
        credentials: true
    }));
    app.use(express_1.default.json({
        limit: '15mb',
        verify: (req, _res, buf) => {
            req.rawBody = buf;
        }
    }));
    app.use(express_1.default.urlencoded({ extended: true, limit: '15mb' }));
    app.use('/uploads', express_1.default.static(path_1.default.resolve(process.cwd(), 'uploads')));
    // Request correlation / trace ID & gzip JSON response compression
    app.use(request_id_1.requestIdMiddleware);
    app.use(compression_1.compressionMiddleware);
    // Root route: Redirect browsers to Swagger UI documentation, return API info for JSON clients
    app.get('/', (req, res) => {
        if (req.accepts('html')) {
            return res.redirect('/api/docs/');
        }
        return res.status(200).json((0, api_response_1.createSuccessResponse)({
            name: 'DharmaDarshan Astrology & Customer Management API',
            version: '1.0.0',
            docs: '/api/docs/',
            health: '/health',
            ready: '/ready',
            status: 'DEPLOYED_LATEST'
        }, 'Welcome to FaithTech DharmaDarshan API', req.traceId));
    });
    // Health check & readiness probes (unthrottled)
    app.get('/health', (req, res) => {
        res.status(200).json((0, api_response_1.createSuccessResponse)({
            status: 'UP',
            uptime: process.uptime(),
            timestamp: new Date().toISOString(),
            version: '1.0.0',
            deployment: 'LATEST'
        }, 'Service is healthy', req.traceId));
    });
    app.get('/ready', async (req, res) => {
        try {
            await database_1.prisma.$queryRaw `SELECT 1`;
            res.status(200).json((0, api_response_1.createSuccessResponse)({
                database: 'CONNECTED',
                redis: (0, redis_1.isRedisAvailable)() ? 'CONNECTED' : 'DEGRADED',
                status: 'READY'
            }, 'Service and database are ready', req.traceId));
        }
        catch (error) {
            res.status(503).json((0, api_response_1.createErrorResponse)('Service not ready: Database connection failed', [{ code: 'DATABASE_UNAVAILABLE', message: 'Unable to reach PostgreSQL database' }], req.traceId));
        }
    });
    // Swagger Documentation Options
    const swaggerUiOptions = {
        swaggerOptions: {
            persistAuthorization: true,
            displayRequestDuration: true,
            tryItOutEnabled: true, // Enables Try It Out by default so parameters and body inputs are editable immediately
            filter: true
        },
        customSiteTitle: 'DharmaDarshan API Documentation'
    };
    // Swagger Documentation aliases & trailing slash handlers
    app.get(['/docs', '/swagger'], (req, res) => {
        res.redirect('/api/docs/');
    });
    // Swagger Documentation
    app.use('/api/docs', swagger_ui_express_1.default.serve, swagger_ui_express_1.default.setup(openapi_json_1.default, swaggerUiOptions));
    app.get('/api/docs.json', (req, res) => {
        res.json(openapi_json_1.default);
    });
    // Global rate limiter applied to API endpoints
    app.use('/api', rate_limiter_1.globalLimiter);
    // Mount versioned module routes
    app.use('/api/v1/auth', auth_routes_1.authRoutes);
    app.use('/api/v1/astrologer/auth', astrologer_auth_routes_1.astrologerAuthRoutes);
    app.use('/api/v1/admin/auth', admin_auth_routes_1.adminAuthRoutes);
    app.use('/api/v1/admin', admin_groups_routes_1.adminRbacRoutes);
    app.use('/api/v1/admin', admin_users_routes_1.adminUsersRoutes);
    app.use('/api/v1/admin/audit-logs', admin_audit_routes_1.adminAuditRoutes);
    app.use('/api/v1/customer', customer_feature_routes_1.customerV1Router);
    app.use('/api/v1/customers', customer_feature_routes_1.customerV1Router);
    app.use('/api/v1/customers/me', customer_routes_1.customerRoutes);
    app.use('/api/v1/users', profile_routes_1.profileRoutes);
    app.use('/api/v1/users', birth_details_routes_1.birthDetailsRoutes);
    app.use('/api/v1/users', user_routes_1.userRoutes);
    app.use('/api/v1/astrologer/presence', astrologer_presence_routes_1.astrologerPresenceRoutes);
    app.use('/api/v1/astrologer/pricing', astrologer_pricing_routes_1.astrologerPricingRoutes);
    app.use('/api/v1/admin/pricing', admin_pricing_routes_1.adminPricingRoutes);
    app.use('/api/v1/astrologers', customer_presence_routes_1.customerPresenceRoutes);
    app.use('/api/v1/astrologers', customer_pricing_routes_1.customerPricingRoutes);
    app.use('/api/v1/astrologers', astrologer_routes_1.astrologerRoutes);
    app.use('/api/v1/admin/astrologers', admin_presence_routes_1.adminPresenceRoutes);
    app.use('/api/v1/admin/astrologers', admin_astrologer_routes_1.adminAstrologerRoutes);
    app.use('/api/v1/admin/customers', admin_customers_routes_1.adminCustomersRoutes);
    app.use('/api/v1/admin/dashboard', admin_dashboard_routes_1.adminDashboardRoutes);
    app.use('/api/v1/admin/policies', policies_routes_1.adminPoliciesRoutes);
    app.use('/api/v1/policies', policies_routes_1.publicPoliciesRoutes);
    app.use('/api/v1/admin/notifications', admin_notifications_routes_1.adminNotificationsRoutes);
    app.use('/api/v1/poojas', pooja_routes_1.poojaRoutes);
    app.use('/api/v1/pooja-bookings', pooja_booking_routes_1.poojaBookingRoutes);
    app.use('/api/v1/bookings', booking_cancel_routes_1.bookingCancelRoutes);
    app.use('/api/v1/refunds', refund_routes_1.refundRoutes);
    app.use('/api/v1/admin/refunds', admin_refund_routes_1.adminRefundRoutes);
    app.use('/api/v1/admin/poojas/presets', admin_pooja_presets_routes_1.adminPoojaPresetsRoutes);
    app.use('/api/v1/admin/poojas', admin_pooja_routes_1.adminPoojaRoutes);
    app.use('/api/v1/admin/pooja-bookings', admin_pooja_booking_routes_1.adminPoojaBookingRoutes);
    app.use('/api/v1/faqs', faq_routes_1.faqRoutes);
    app.use('/api/v1/admin/faqs', admin_faq_routes_1.adminFaqRoutes);
    app.use('/api/v1/admin/pooja-categories', admin_pooja_masters_routes_1.adminPoojaCategoryRoutes);
    app.use('/api/v1/admin/pooja-reviews', admin_pooja_reviews_routes_1.adminPoojaReviewRoutes);
    app.use('/api/v1/admin/priests', admin_pooja_masters_routes_1.adminPriestRoutes);
    app.use('/api/v1', review_routes_1.reviewRoutes);
    app.use('/api/v1/wallet', wallet_routes_1.walletRoutes);
    app.use('/api/v1/payments', payment_routes_1.paymentRoutes);
    app.use('/api/v1/consultations', billing_routes_1.consultationBillingRoutes);
    app.use('/api/v1/admin', admin_wallet_routes_1.adminWalletRoutes);
    app.use('/api/v1/admin', admin_finance_routes_1.adminFinanceRoutes);
    app.use('/api/v1/chat', chat_routes_1.chatRoutes);
    app.use('/api/v1/astrologer/chat', astrologer_chat_routes_1.astrologerChatRoutes);
    app.use('/api/v1/admin/chat', admin_chat_routes_1.adminChatRoutes);
    app.use('/api/v1/masters', partner_routes_1.mastersRoutes);
    app.use('/api/v1/partner', partner_routes_1.partnerRoutes);
    app.use('/api/v1/calls', calls_routes_1.callSignalingRoutes);
    // Catch-all 404 handler
    app.use((req, res) => {
        res.status(404).json((0, api_response_1.createErrorResponse)(`Endpoint ${req.method} ${req.originalUrl} not found`, [{ code: 'ROUTE_NOT_FOUND', message: 'The requested route does not exist' }], req.traceId));
    });
    // Centralized Error Handler
    app.use(error_handler_1.errorHandler);
    return app;
}
exports.app = createApp();
