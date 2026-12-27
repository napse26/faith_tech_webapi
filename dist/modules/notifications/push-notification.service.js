"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.pushNotificationService = void 0;
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const firebase_admin_1 = __importDefault(require("firebase-admin"));
const database_1 = require("../../config/database");
const env_1 = require("../../config/env");
const logger_1 = require("../../common/utils/logger");
const INVALID_TOKEN_CODES = new Set([
    'messaging/registration-token-not-registered',
    'messaging/invalid-registration-token',
    'messaging/invalid-argument',
]);
class PushNotificationService {
    initialized = false;
    initAttempted = false;
    ensureInitialized() {
        if (this.initialized)
            return true;
        if (firebase_admin_1.default.apps.length > 0) {
            this.initialized = true;
            return true;
        }
        if (this.initAttempted)
            return false;
        this.initAttempted = true;
        try {
            const serviceAccountPath = env_1.env.FIREBASE_SERVICE_ACCOUNT_PATH?.trim();
            if (serviceAccountPath) {
                const resolved = path_1.default.isAbsolute(serviceAccountPath)
                    ? serviceAccountPath
                    : path_1.default.resolve(process.cwd(), serviceAccountPath);
                if (fs_1.default.existsSync(resolved)) {
                    const raw = fs_1.default.readFileSync(resolved, 'utf8');
                    const creds = JSON.parse(raw);
                    firebase_admin_1.default.initializeApp({ credential: firebase_admin_1.default.credential.cert(creds) });
                    this.initialized = true;
                    logger_1.logger.info({ projectId: creds.projectId }, 'Firebase Admin SDK initialized from file');
                    return true;
                }
            }
            if (env_1.env.FIREBASE_PROJECT_ID && env_1.env.FIREBASE_CLIENT_EMAIL && env_1.env.FIREBASE_PRIVATE_KEY) {
                firebase_admin_1.default.initializeApp({
                    credential: firebase_admin_1.default.credential.cert({
                        projectId: env_1.env.FIREBASE_PROJECT_ID,
                        clientEmail: env_1.env.FIREBASE_CLIENT_EMAIL,
                        privateKey: env_1.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
                    }),
                });
                this.initialized = true;
                logger_1.logger.info({ projectId: env_1.env.FIREBASE_PROJECT_ID }, 'Firebase Admin SDK initialized from env');
                return true;
            }
            logger_1.logger.warn('Firebase Admin SDK not configured; push notifications disabled');
            return false;
        }
        catch (err) {
            logger_1.logger.error({ err: err?.message }, 'Failed to initialize Firebase Admin SDK');
            return false;
        }
    }
    isConfigured() {
        return this.ensureInitialized();
    }
    async registerDeviceToken(userId, params) {
        const token = params.token.trim();
        if (!token)
            return null;
        const existing = await database_1.prisma.user_devices.findFirst({
            where: { user_id: userId, device_token: token },
            select: { device_id: true },
        });
        if (existing) {
            return database_1.prisma.user_devices.update({
                where: { device_id: existing.device_id },
                data: {
                    device_type: params.deviceType ?? undefined,
                    app_version: params.appVersion ?? undefined,
                    is_active: true,
                    login_time: new Date(),
                },
            });
        }
        return database_1.prisma.user_devices.create({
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
    async unregisterDeviceToken(userId, token) {
        if (token && token.trim()) {
            await database_1.prisma.user_devices.updateMany({
                where: { user_id: userId, device_token: token.trim() },
                data: { is_active: false },
            });
            return;
        }
        await database_1.prisma.user_devices.updateMany({
            where: { user_id: userId, is_active: true },
            data: { is_active: false },
        });
    }
    async sendToUser(userId, payload) {
        return this.sendToUsers([userId], payload);
    }
    async sendToUsers(userIds, payload) {
        if (userIds.length === 0)
            return { sent: 0, failed: 0 };
        if (!this.ensureInitialized())
            return { sent: 0, failed: 0 };
        const devices = await database_1.prisma.user_devices.findMany({
            where: {
                user_id: { in: userIds },
                is_active: true,
                device_token: { not: null },
            },
            select: { device_id: true, device_token: true },
        });
        const uniqueTokens = Array.from(new Set(devices
            .map((d) => d.device_token?.trim())
            .filter((t) => Boolean(t && t.length > 10))));
        if (uniqueTokens.length === 0)
            return { sent: 0, failed: 0 };
        let sent = 0;
        let failed = 0;
        const invalidTokens = [];
        // FCM sendEachForMulticast supports up to 500 tokens per batch
        for (let i = 0; i < uniqueTokens.length; i += 500) {
            const batch = uniqueTokens.slice(i, i + 500);
            try {
                const res = await firebase_admin_1.default.messaging().sendEachForMulticast({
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
            }
            catch (err) {
                failed += batch.length;
                logger_1.logger.error({ err: err?.message }, 'FCM multicast batch failed');
            }
        }
        if (invalidTokens.length > 0) {
            await database_1.prisma.user_devices
                .updateMany({
                where: { device_token: { in: invalidTokens } },
                data: { is_active: false },
            })
                .catch(() => undefined);
        }
        return { sent, failed };
    }
}
exports.pushNotificationService = new PushNotificationService();
