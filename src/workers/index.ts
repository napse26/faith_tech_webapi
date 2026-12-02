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
import { logger } from '../common/utils/logger';

export function startAllWorkers(): void {
  logger.info('Starting background chat, billing, and presence workers...');
  startChatExpiryWorker();
  startChatBillingWorker();
  startOutboxWorker();
  startPresenceExpirationWorker();
  startPresenceReconciliationWorker();
}

export function stopAllWorkers(): void {
  logger.info('Stopping background chat, billing, and presence workers...');
  stopChatExpiryWorker();
  stopChatBillingWorker();
  stopOutboxWorker();
  stopPresenceExpirationWorker();
  stopPresenceReconciliationWorker();
}
