import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.string().transform(Number).default('3000'),
  API_BASE_URL: z.string().url().default('http://localhost:3000'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  DIRECT_URL: z.string().optional().default(''),
  DB_ENV: z.enum(['supabase', 'aws', 'local']).optional().default('supabase'),
  STORAGE_PROVIDER: z.enum(['s3', 'supabase', 'local']).optional().default('s3'),
  AWS_REGION: z.string().optional().default('ap-south-1'),
  AWS_S3_BUCKET: z.string().optional().default(''),
  AWS_ACCESS_KEY_ID: z.string().optional().default(''),
  AWS_SECRET_ACCESS_KEY: z.string().optional().default(''),
  REDIS_URL: z.string().optional().default(''),
  REDIS_PASSWORD: z.string().optional().default(''),
  HEARTBEAT_INTERVAL: z
    .string()
    .optional()
    .transform((v) => (v ? Number(v) : 15000))
    .default('15000'),
  PRESENCE_TTL: z
    .string()
    .optional()
    .transform((v) => (v ? Number(v) : 45000))
    .default('45000'),
  PRESENCE_RECONCILIATION_INTERVAL: z
    .string()
    .optional()
    .transform((v) => (v ? Number(v) : 30000))
    .default('30000'),
  FRONTEND_ASTROLOGER_URL: z.string().optional().default(''),
  FRONTEND_CUSTOMER_URL: z.string().optional().default(''),
  FRONTEND_ADMIN_URL: z.string().optional().default(''),

  JWT_ISSUER: z.string().default('dharmadarshan-api'),
  JWT_AUDIENCE: z.string().default('dharmadarshan-mobile'),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_ACCESS_TOKEN_TTL: z.string().default('24h'),
  REFRESH_TOKEN_TTL_DAYS: z.string().transform(Number).default('30'),

  ASTROLOGER_JWT_ACCESS_TOKEN_TTL: z.string().default('15m'),
  ASTROLOGER_REFRESH_TOKEN_TTL_DAYS: z
    .string()
    .optional()
    .transform((v) => (v ? Number(v) : 30))
    .default('30'),
  ASTROLOGER_OTP_LENGTH: z
    .string()
    .optional()
    .transform((v) => (v ? Number(v) : 4))
    .default('4'),
  ASTROLOGER_OTP_EXPIRY_SECONDS: z
    .string()
    .optional()
    .transform((v) => (v ? Number(v) : 300))
    .default('300'),
  ASTROLOGER_OTP_MAX_ATTEMPTS: z
    .string()
    .optional()
    .transform((v) => (v ? Number(v) : 5))
    .default('5'),
  ASTROLOGER_OTP_RESEND_COOLDOWN_SECONDS: z
    .string()
    .optional()
    .transform((v) => (v ? Number(v) : 60))
    .default('60'),
  ASTROLOGER_OTP_MAX_RESENDS: z
    .string()
    .optional()
    .transform((v) => (v ? Number(v) : 5))
    .default('5'),

  OTP_LENGTH: z.string().optional().transform((v) => (v ? Number(v) : 4)).default('4'),
  OTP_TTL_SECONDS: z
    .string()
    .optional()
    .transform((v) => (v ? Number(v) : 300))
    .default('300'),
  OTP_EXPIRY_SECONDS: z
    .string()
    .optional()
    .transform((v) => (v ? Number(v) : 300))
    .default('300'),
  OTP_MAX_ATTEMPTS: z.string().transform(Number).default('5'),
  OTP_RESEND_COOLDOWN_SECONDS: z
    .string()
    .optional()
    .transform((v) => (v ? Number(v) : 90))
    .default('90'),
  OTP_RESEND_COOLDOWN: z
    .string()
    .optional()
    .transform((v) => (v ? Number(v) : 90))
    .default('90'),
  OTP_HMAC_SECRET: z.string().min(32, 'OTP_HMAC_SECRET must be at least 32 characters'),
  DEV_SAMPLE_OTP: z.string().default('1234'),
  USE_SAMPLE_OTP: z
    .string()
    .optional()
    .transform((v) => (v !== undefined ? v === 'true' || v === '1' : true))
    .default('true'),

  SMS_PROVIDER: z.enum(['mock', 'twilio', 'gupshup', 'msg91', 'exotel']).default('mock'),
  SMS_API_KEY: z.string().optional().default(''),
  SMS_SENDER_ID: z.string().default('DHARMA'),
  MSG91_AUTH_KEY: z.string().optional().default(''),
  MSG91_TEMPLATE_ID: z.string().optional().default(''),

  RAZORPAY_KEY_ID: z.string().optional().default(''),
  RAZORPAY_KEY_SECRET: z.string().optional().default(''),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional().default(''),

  AGORA_APP_ID: z.string().optional().default(''),
  AGORA_APP_CERTIFICATE: z.string().optional().default(''),
  AGORA_TOKEN_TTL_SECONDS: z
    .string()
    .optional()
    .transform((v) => (v ? Number(v) : 3600))
    .default('3600'),

  FIREBASE_SERVICE_ACCOUNT_PATH: z.string().optional().default(''),
  FIREBASE_PROJECT_ID: z.string().optional().default(''),
  FIREBASE_CLIENT_EMAIL: z.string().optional().default(''),
  FIREBASE_PRIVATE_KEY: z.string().optional().default(''),

  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info')
});

const parsedEnv = envSchema.safeParse(process.env);

if (!parsedEnv.success) {
  console.error('❌ Invalid environment configuration:');
  console.error(JSON.stringify(parsedEnv.error.format(), null, 2));
  process.exit(1);
}

export const env = parsedEnv.data;
export type Env = typeof env;
