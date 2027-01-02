"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.env = void 0;
const dotenv_1 = __importDefault(require("dotenv"));
const zod_1 = require("zod");
dotenv_1.default.config();
const envSchema = zod_1.z.object({
    NODE_ENV: zod_1.z.enum(['development', 'test', 'production']).default('development'),
    PORT: zod_1.z.string().transform(Number).default('3000'),
    API_BASE_URL: zod_1.z.string().url().default('http://localhost:3000'),
    DATABASE_URL: zod_1.z.string().min(1, 'DATABASE_URL is required'),
    DIRECT_URL: zod_1.z.string().optional().default(''),
    DB_ENV: zod_1.z.enum(['supabase', 'aws', 'local']).optional().default('supabase'),
    STORAGE_PROVIDER: zod_1.z.enum(['s3', 'supabase', 'local']).optional().default('s3'),
    AWS_REGION: zod_1.z.string().optional().default('ap-south-1'),
    AWS_S3_BUCKET: zod_1.z.string().optional().default(''),
    AWS_ACCESS_KEY_ID: zod_1.z.string().optional().default(''),
    AWS_SECRET_ACCESS_KEY: zod_1.z.string().optional().default(''),
    REDIS_URL: zod_1.z.string().optional().default(''),
    REDIS_PASSWORD: zod_1.z.string().optional().default(''),
    HEARTBEAT_INTERVAL: zod_1.z
        .string()
        .optional()
        .transform((v) => (v ? Number(v) : 15000))
        .default('15000'),
    PRESENCE_TTL: zod_1.z
        .string()
        .optional()
        .transform((v) => (v ? Number(v) : 45000))
        .default('45000'),
    PRESENCE_RECONCILIATION_INTERVAL: zod_1.z
        .string()
        .optional()
        .transform((v) => (v ? Number(v) : 30000))
        .default('30000'),
    FRONTEND_ASTROLOGER_URL: zod_1.z.string().optional().default(''),
    FRONTEND_CUSTOMER_URL: zod_1.z.string().optional().default(''),
    FRONTEND_ADMIN_URL: zod_1.z.string().optional().default(''),
    JWT_ISSUER: zod_1.z.string().default('dharmadarshan-api'),
    JWT_AUDIENCE: zod_1.z.string().default('dharmadarshan-mobile'),
    JWT_ACCESS_SECRET: zod_1.z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
    JWT_ACCESS_TOKEN_TTL: zod_1.z.string().default('24h'),
    REFRESH_TOKEN_TTL_DAYS: zod_1.z.string().transform(Number).default('30'),
    ASTROLOGER_JWT_ACCESS_TOKEN_TTL: zod_1.z.string().default('15m'),
    ASTROLOGER_REFRESH_TOKEN_TTL_DAYS: zod_1.z
        .string()
        .optional()
        .transform((v) => (v ? Number(v) : 30))
        .default('30'),
    ASTROLOGER_OTP_LENGTH: zod_1.z
        .string()
        .optional()
        .transform((v) => (v ? Number(v) : 4))
        .default('4'),
    ASTROLOGER_OTP_EXPIRY_SECONDS: zod_1.z
        .string()
        .optional()
        .transform((v) => (v ? Number(v) : 300))
        .default('300'),
    ASTROLOGER_OTP_MAX_ATTEMPTS: zod_1.z
        .string()
        .optional()
        .transform((v) => (v ? Number(v) : 5))
        .default('5'),
    ASTROLOGER_OTP_RESEND_COOLDOWN_SECONDS: zod_1.z
        .string()
        .optional()
        .transform((v) => (v ? Number(v) : 60))
        .default('60'),
    ASTROLOGER_OTP_MAX_RESENDS: zod_1.z
        .string()
        .optional()
        .transform((v) => (v ? Number(v) : 5))
        .default('5'),
    OTP_LENGTH: zod_1.z.string().optional().transform((v) => (v ? Number(v) : 4)).default('4'),
    OTP_TTL_SECONDS: zod_1.z
        .string()
        .optional()
        .transform((v) => (v ? Number(v) : 300))
        .default('300'),
    OTP_EXPIRY_SECONDS: zod_1.z
        .string()
        .optional()
        .transform((v) => (v ? Number(v) : 300))
        .default('300'),
    OTP_MAX_ATTEMPTS: zod_1.z.string().transform(Number).default('5'),
    OTP_RESEND_COOLDOWN_SECONDS: zod_1.z
        .string()
        .optional()
        .transform((v) => (v ? Number(v) : 90))
        .default('90'),
    OTP_RESEND_COOLDOWN: zod_1.z
        .string()
        .optional()
        .transform((v) => (v ? Number(v) : 90))
        .default('90'),
    OTP_HMAC_SECRET: zod_1.z.string().min(32, 'OTP_HMAC_SECRET must be at least 32 characters'),
    DEV_SAMPLE_OTP: zod_1.z.string().default('1234'),
    USE_SAMPLE_OTP: zod_1.z
        .string()
        .optional()
        .transform((v) => (v !== undefined ? v === 'true' || v === '1' : true))
        .default('true'),
    SMS_PROVIDER: zod_1.z.enum(['mock', 'twilio', 'gupshup', 'msg91', 'exotel']).default('mock'),
    SMS_API_KEY: zod_1.z.string().optional().default(''),
    SMS_SENDER_ID: zod_1.z.string().default('DHARMA'),
    MSG91_AUTH_KEY: zod_1.z.string().optional().default(''),
    MSG91_TEMPLATE_ID: zod_1.z.string().optional().default(''),
    RAZORPAY_KEY_ID: zod_1.z.string().optional().default(''),
    RAZORPAY_KEY_SECRET: zod_1.z.string().optional().default(''),
    RAZORPAY_WEBHOOK_SECRET: zod_1.z.string().optional().default(''),
    AGORA_APP_ID: zod_1.z.string().optional().default(''),
    AGORA_APP_CERTIFICATE: zod_1.z.string().optional().default(''),
    AGORA_TOKEN_TTL_SECONDS: zod_1.z
        .string()
        .optional()
        .transform((v) => (v ? Number(v) : 3600))
        .default('3600'),
    FIREBASE_SERVICE_ACCOUNT_PATH: zod_1.z.string().optional().default(''),
    FIREBASE_PROJECT_ID: zod_1.z.string().optional().default(''),
    FIREBASE_CLIENT_EMAIL: zod_1.z.string().optional().default(''),
    FIREBASE_PRIVATE_KEY: zod_1.z.string().optional().default(''),
    LOG_LEVEL: zod_1.z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info')
});
const parsedEnv = envSchema.safeParse(process.env);
if (!parsedEnv.success) {
    console.error('❌ Invalid environment configuration:');
    console.error(JSON.stringify(parsedEnv.error.format(), null, 2));
    process.exit(1);
}
exports.env = parsedEnv.data;
