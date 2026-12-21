import pino from 'pino';
import { env } from '../../config/env';

export const REDACTED_LOG_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-api-key"]',
  'req.body.otp',
  'req.body.password',
  'req.body.refreshToken',
  'req.body.accessToken',
  'body.otp',
  'body.password',
  'body.refreshToken',
  'body.accessToken',
  'authorization',
  'otp',
  'otpHash',
  'refreshToken',
  'accessToken',
  'token',
  'password',
  'secret',
  '*.authorization',
  '*.otp',
  '*.password',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.secret'
];

export const logger = pino({
  level: env.LOG_LEVEL,
  redact: {
    paths: REDACTED_LOG_PATHS,
    censor: '[REDACTED]'
  },
  timestamp: pino.stdTimeFunctions.isoTime
});
