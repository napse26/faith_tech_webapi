"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const http_1 = __importDefault(require("http"));
const app_1 = require("./app");
const env_1 = require("./config/env");
const database_1 = require("./config/database");
const db_clock_1 = require("./common/utils/db-clock");
const redis_1 = require("./config/redis");
const logger_1 = require("./common/utils/logger");
const socket_1 = require("./realtime/socket");
const workers_1 = require("./workers");
const presence_reconciliation_worker_1 = require("./modules/astrologer-presence/workers/presence-reconciliation.worker");
async function bootstrap() {
    try {
        // 1. Validate database connection
        logger_1.logger.info('Connecting to PostgreSQL database...');
        await (0, database_1.connectDatabase)();
        logger_1.logger.info('Connected to PostgreSQL successfully.');
        // Warm PostgreSQL clock-skew offset cache in background so getDbNow() is 0ms on hot paths
        (0, db_clock_1.syncDbClockOffset)().catch(() => { });
        // 2. Initialize Redis (enters controlled degraded mode if unavailable, never crashes)
        await (0, redis_1.initRedis)();
        (0, redis_1.onRedisReconnect)(async () => {
            logger_1.logger.info('Redis reconnected — triggering automatic presence reconciliation...');
            await (0, presence_reconciliation_worker_1.runPresenceReconciliation)();
        });
        // 3. Create Node HTTP server and bind Socket.IO (with optional Redis Adapter)
        const server = http_1.default.createServer(app_1.app);
        await (0, socket_1.initSocketIO)(server);
        // 4. Start background asynchronous workers (chat, billing, outbox, presence expiration & reconciliation)
        if (process.env.DISABLE_BACKGROUND_WORKERS === 'true') {
            logger_1.logger.info('Background workers disabled via DISABLE_BACKGROUND_WORKERS=true');
        }
        else {
            (0, workers_1.startAllWorkers)();
        }
        server.listen(env_1.env.PORT, '0.0.0.0', () => {
            logger_1.logger.info(`🚀 FaithTech Astrology API server is running on http://0.0.0.0:${env_1.env.PORT} in ${env_1.env.NODE_ENV} mode`);
            logger_1.logger.info(`📚 Swagger UI documentation available at http://0.0.0.0:${env_1.env.PORT}/api/docs/`);
            logger_1.logger.info(`💓 Health check available at http://0.0.0.0:${env_1.env.PORT}/health`);
            logger_1.logger.info(`⚡ Socket.IO realtime connection ready at ws://0.0.0.0:${env_1.env.PORT}`);
        });
        // Graceful shutdown handling
        const shutdown = async (signal) => {
            logger_1.logger.info(`${signal} received. Initiating graceful shutdown...`);
            (0, workers_1.stopAllWorkers)();
            await (0, socket_1.closeSocketIO)();
            await (0, redis_1.disconnectRedis)();
            server.close(async () => {
                logger_1.logger.info('HTTP server closed.');
                await (0, database_1.disconnectDatabase)();
                logger_1.logger.info('Database connection closed.');
                process.exit(0);
            });
            // Force shutdown if hung
            setTimeout(() => {
                logger_1.logger.error('Forcefully terminating process after 10s timeout.');
                process.exit(1);
            }, 10000).unref();
        };
        process.on('SIGTERM', () => shutdown('SIGTERM'));
        process.on('SIGINT', () => shutdown('SIGINT'));
    }
    catch (error) {
        logger_1.logger.fatal({ error }, 'Failed to start application server');
        process.exit(1);
    }
}
bootstrap();
