import { startChatExpiryWorker, stopChatExpiryWorker } from './chat-expiry.worker';
import { startChatBillingWorker, stopChatBillingWorker } from './chat-billing.worker';
import { startOutboxWorker, stopOutboxWorker } from './outbox.worker';
import {
  startPresenceExpirationWorker,
  stopPresenceExpirationWorker
} from '../modules/astrologer-presence/workers/presence-expiration.worker';
import {
  startPresenceReconciliationWorker,
  stopPresenceReconciliationWorker
} from '../modules/astrologer-presence/workers/presence-reconciliation.worker';
import {
  startPricingOfferExpiryWorker,
  stopPricingOfferExpiryWorker
} from '../modules/astrologer-pricing/workers/pricing-offer-expiry.worker';
import { logger } from '../common/utils/logger';

export function startAllWorkers(): void {
  logger.info('Starting background chat, billing, presence, and pricing workers...');
  startChatExpiryWorker();
  startChatBillingWorker();
  startOutboxWorker();
  startPresenceExpirationWorker();
  startPresenceReconciliationWorker();
  startPricingOfferExpiryWorker();
}

export function stopAllWorkers(): void {
  logger.info('Stopping background chat, billing, presence, and pricing workers...');
  stopChatExpiryWorker();
  stopChatBillingWorker();
  stopOutboxWorker();
  stopPresenceExpirationWorker();
  stopPresenceReconciliationWorker();
  stopPricingOfferExpiryWorker();
}
