"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.logger = exports.REDACTED_LOG_PATHS = void 0;
const pino_1 = __importDefault(require("pino"));
const env_1 = require("../../config/env");
exports.REDACTED_LOG_PATHS = [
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
exports.logger = (0, pino_1.default)({
    level: env_1.env.LOG_LEVEL,
    redact: {
        paths: exports.REDACTED_LOG_PATHS,
        censor: '[REDACTED]'
    },
    timestamp: pino_1.default.stdTimeFunctions.isoTime
});
