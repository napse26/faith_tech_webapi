"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminMailerService = void 0;
const logger_1 = require("../../common/utils/logger");
/**
 * Pluggable admin email dispatcher (zero SMS dependency per D-0008).
 * If ADMIN_RESET_MAILER_WEBHOOK_URL is configured, posts the payload there;
 * otherwise logs a non-secret structured notice (raw token is never logged in production).
 */
exports.adminMailerService = {
    async sendPasswordResetEmail(payload) {
        const webhookUrl = process.env.ADMIN_RESET_MAILER_WEBHOOK_URL;
        if (webhookUrl) {
            try {
                const res = await fetch(webhookUrl, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload),
                });
                if (!res.ok) {
                    logger_1.logger.error({ status: res.status, toEmail: payload.toEmail }, 'Admin reset mailer webhook returned non-2xx status');
                }
                return;
            }
            catch (err) {
                logger_1.logger.error({ err: err?.message, toEmail: payload.toEmail }, 'Failed to dispatch admin reset email via webhook');
                return;
            }
        }
        logger_1.logger.info({
            event: 'admin_auth.reset_email_dispatched',
            toEmail: payload.toEmail,
            expiresMinutes: payload.expiresMinutes,
        }, 'Admin password reset email dispatched via local mailer fallback');
    },
};
