"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.startAllWorkers = startAllWorkers;
exports.stopAllWorkers = stopAllWorkers;
const chat_expiry_worker_1 = require("./chat-expiry.worker");
const chat_billing_worker_1 = require("./chat-billing.worker");
const outbox_worker_1 = require("./outbox.worker");
const presence_expiration_worker_1 = require("../modules/astrologer-presence/workers/presence-expiration.worker");
const presence_reconciliation_worker_1 = require("../modules/astrologer-presence/workers/presence-reconciliation.worker");
const pricing_offer_expiry_worker_1 = require("../modules/astrologer-pricing/workers/pricing-offer-expiry.worker");
const logger_1 = require("../common/utils/logger");
function startAllWorkers() {
    logger_1.logger.info('Starting background chat, billing, presence, and pricing workers...');
    (0, chat_expiry_worker_1.startChatExpiryWorker)();
    (0, chat_billing_worker_1.startChatBillingWorker)();
    (0, outbox_worker_1.startOutboxWorker)();
    (0, presence_expiration_worker_1.startPresenceExpirationWorker)();
    (0, presence_reconciliation_worker_1.startPresenceReconciliationWorker)();
    (0, pricing_offer_expiry_worker_1.startPricingOfferExpiryWorker)();
}
function stopAllWorkers() {
    logger_1.logger.info('Stopping background chat, billing, presence, and pricing workers...');
    (0, chat_expiry_worker_1.stopChatExpiryWorker)();
    (0, chat_billing_worker_1.stopChatBillingWorker)();
    (0, outbox_worker_1.stopOutboxWorker)();
    (0, presence_expiration_worker_1.stopPresenceExpirationWorker)();
    (0, presence_reconciliation_worker_1.stopPresenceReconciliationWorker)();
    (0, pricing_offer_expiry_worker_1.stopPricingOfferExpiryWorker)();
}
