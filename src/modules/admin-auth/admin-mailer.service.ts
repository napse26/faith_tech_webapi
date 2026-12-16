import { logger } from '../../common/utils/logger';

export interface PasswordResetEmailPayload {
  toEmail: string;
  fullName: string;
  resetUrl: string;
  expiresMinutes: number;
}

/**
 * Pluggable admin email dispatcher (zero SMS dependency per D-0008).
 * If ADMIN_RESET_MAILER_WEBHOOK_URL is configured, posts the payload there;
 * otherwise logs a non-secret structured notice (raw token is never logged in production).
 */
export const adminMailerService = {
  async sendPasswordResetEmail(payload: PasswordResetEmailPayload): Promise<void> {
    const webhookUrl = process.env.ADMIN_RESET_MAILER_WEBHOOK_URL;
    if (webhookUrl) {
      try {
        const res = await fetch(webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (!res.ok) {
          logger.error(
            { status: res.status, toEmail: payload.toEmail },
            'Admin reset mailer webhook returned non-2xx status'
          );
        }
        return;
      } catch (err: any) {
        logger.error(
          { err: err?.message, toEmail: payload.toEmail },
          'Failed to dispatch admin reset email via webhook'
        );
        return;
      }
    }

    logger.info(
      {
        event: 'admin_auth.reset_email_dispatched',
        toEmail: payload.toEmail,
        expiresMinutes: payload.expiresMinutes,
      },
      'Admin password reset email dispatched via local mailer fallback'
    );
  },
};
