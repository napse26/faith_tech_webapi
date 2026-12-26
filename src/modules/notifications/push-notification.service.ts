import fs from 'fs';
import path from 'path';
import admin from 'firebase-admin';
import { prisma } from '../../config/database';
import { env } from '../../config/env';
import { logger } from '../../common/utils/logger';

export interface PushPayload {
  title: string;
  body: string;
  data?: Record<string, string>;
  channelId?: string;
  priority?: 'high' | 'normal';
  sound?: string;
}

const INVALID_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
  'messaging/invalid-argument',
]);

class PushNotificationService {
  private initialized = false;
  private initAttempted = false;

  private ensureInitialized(): boolean {
    if (this.initialized) return true;
    if (admin.apps.length > 0) {
      this.initialized = true;
      return true;
    }
    if (this.initAttempted) return false;
    this.initAttempted = true;

    try {
      const serviceAccountPath = env.FIREBASE_SERVICE_ACCOUNT_PATH?.trim();
      if (serviceAccountPath) {
        const resolved = path.isAbsolute(serviceAccountPath)
          ? serviceAccountPath
          : path.resolve(process.cwd(), serviceAccountPath);
        if (fs.existsSync(resolved)) {
          const raw = fs.readFileSync(resolved, 'utf8');
          const creds = JSON.parse(raw) as admin.ServiceAccount;
          admin.initializeApp({ credential: admin.credential.cert(creds) });
          this.initialized = true;
          logger.info({ projectId: creds.projectId }, 'Firebase Admin SDK initialized from file');
          return true;
        }
      }

      if (env.FIREBASE_PROJECT_ID && env.FIREBASE_CLIENT_EMAIL && env.FIREBASE_PRIVATE_KEY) {
        admin.initializeApp({
          credential: admin.credential.cert({
            projectId: env.FIREBASE_PROJECT_ID,
            clientEmail: env.FIREBASE_CLIENT_EMAIL,
            privateKey: env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
          }),
        });
        this.initialized = true;
        logger.info({ projectId: env.FIREBASE_PROJECT_ID }, 'Firebase Admin SDK initialized from env');
        return true;
      }

      logger.warn('Firebase Admin SDK not configured; push notifications disabled');
      return false;
    } catch (err: any) {
      logger.error({ err: err?.message }, 'Failed to initialize Firebase Admin SDK');
      return false;
    }
  }

  isConfigured(): boolean {
    return this.ensureInitialized();
  }

  async registerDeviceToken(
    userId: bigint,
    params: { token: string; deviceType?: string; appVersion?: string }
  ) {
    const token = params.token.trim();
    if (!token) return null;

    const existing = await prisma.user_devices.findFirst({
      where: { user_id: userId, device_token: token },
      select: { device_id: true },
    });

    if (existing) {
      return prisma.user_devices.update({
        where: { device_id: existing.device_id },
        data: {
          device_type: params.deviceType ?? undefined,
          app_version: params.appVersion ?? undefined,
          is_active: true,
          login_time: new Date(),
        },
      });
    }

    return prisma.user_devices.create({
      data: {
        user_id: userId,
        device_token: token,
        device_type: params.deviceType ?? 'ANDROID',
        app_version: params.appVersion ?? null,
        is_active: true,
        login_time: new Date(),
      },
    });
  }

  async unregisterDeviceToken(userId: bigint, token?: string) {
    if (token && token.trim()) {
      await prisma.user_devices.updateMany({
        where: { user_id: userId, device_token: token.trim() },
        data: { is_active: false },
      });
      return;
    }
    await prisma.user_devices.updateMany({
      where: { user_id: userId, is_active: true },
      data: { is_active: false },
    });
  }

  async sendToUser(
    userId: bigint,
    payload: PushPayload
  ): Promise<{ sent: number; failed: number }> {
    return this.sendToUsers([userId], payload);
  }

  async sendToUsers(
    userIds: bigint[],
    payload: PushPayload
  ): Promise<{ sent: number; failed: number }> {
    if (userIds.length === 0) return { sent: 0, failed: 0 };
    if (!this.ensureInitialized()) return { sent: 0, failed: 0 };

    const devices = await prisma.user_devices.findMany({
      where: {
        user_id: { in: userIds },
        is_active: true,
        device_token: { not: null },
      },
      select: { device_id: true, device_token: true },
    });

    const uniqueTokens = Array.from(
      new Set(
        devices
          .map((d) => d.device_token?.trim())
          .filter((t): t is string => Boolean(t && t.length > 10))
      )
    );

    if (uniqueTokens.length === 0) return { sent: 0, failed: 0 };

    let sent = 0;
    let failed = 0;
    const invalidTokens: string[] = [];

    // FCM sendEachForMulticast supports up to 500 tokens per batch
    for (let i = 0; i < uniqueTokens.length; i += 500) {
      const batch = uniqueTokens.slice(i, i + 500);
      try {
        const res = await admin.messaging().sendEachForMulticast({
          tokens: batch,
          notification: {
            title: payload.title,
            body: payload.body,
          },
          data: payload.data ?? {},
          android: {
            priority: payload.priority === 'high' ? 'high' : 'normal',
            notification: {
              channelId: payload.channelId ?? 'default',
              sound: payload.sound ?? 'default',
              priority: payload.priority === 'high' ? 'max' : 'default',
            },
          },
          apns: {
            headers: {
              'apns-priority': payload.priority === 'high' ? '10' : '5',
            },
            payload: {
              aps: {
                sound: payload.sound ?? 'default',
                contentAvailable: true,
              },
            },
          },
        });

        sent += res.successCount;
        failed += res.failureCount;

        res.responses.forEach((r, idx) => {
          if (!r.success && r.error?.code && INVALID_TOKEN_CODES.has(r.error.code)) {
            invalidTokens.push(batch[idx]);
          }
        });
      } catch (err: any) {
        failed += batch.length;
        logger.error({ err: err?.message }, 'FCM multicast batch failed');
      }
    }

    if (invalidTokens.length > 0) {
      await prisma.user_devices
        .updateMany({
          where: { device_token: { in: invalidTokens } },
          data: { is_active: false },
        })
        .catch(() => undefined);
    }

    return { sent, failed };
  }
}

export const pushNotificationService = new PushNotificationService();
