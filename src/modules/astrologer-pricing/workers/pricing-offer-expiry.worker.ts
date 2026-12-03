import { Prisma } from '@prisma/client';
import { prisma } from '../../../config/database';
import { logger } from '../../../common/utils/logger';
import { pricingCalculatorService } from '../services/pricing-calculator.service';
import { pricingEventsEmitter } from '../sockets/pricing.events';

let timer: NodeJS.Timeout | null = null;
let isRunning = false;

/**
 * Automatically expires approved offers whose effective_until timestamp has passed.
 * - Clears offer_price, discount_amount, discount_percentage so base_price becomes active again.
 * - Records OFFER_EXPIRED audit entry in astrologer_pricing_history.
 * - Emits customer:pricing:updated with the restored base pricing.
 */
export async function runPricingOfferExpirySweep(): Promise<number> {
  if (isRunning) return 0;
  isRunning = true;

  let expiredCount = 0;

  try {
    const now = new Date();
    const expiredOffers = await prisma.astrologer_service_pricing.findMany({
      where: {
        offer_price: { not: null },
        effective_until: { lte: now }
      },
      include: {
        astrologers: { select: { user_id: true } },
        service_master: true
      },
      take: 100
    });

    for (const row of expiredOffers) {
      try {
        const updated = await prisma.$transaction(async (tx) => {
          const cleared = await tx.astrologer_service_pricing.update({
            where: { id: row.id },
            data: {
              offer_price: null,
              discount_amount: new Prisma.Decimal(0),
              discount_percentage: new Prisma.Decimal(0),
              effective_from: null,
              effective_until: null,
              active_request_id: null,
              updated_at: now
            },
            include: { service_master: true }
          });

          if (row.active_request_id) {
            await tx.astrologer_pricing_requests.updateMany({
              where: { id: row.active_request_id, status: 'APPROVED' },
              data: { status: 'EXPIRED', updated_at: now }
            });
          }

          await tx.astrologer_pricing_history.create({
            data: {
              astrologer_id: row.astrologer_id,
              service_master_id: row.service_master_id,
              service_type: row.service_type,
              old_base_price: row.base_price,
              new_base_price: row.base_price,
              old_offer_price: row.offer_price,
              new_offer_price: null,
              request_id: row.active_request_id,
              changed_by_user_id: row.astrologers.user_id,
              action: 'OFFER_EXPIRED',
              remarks: `Approved offer expired automatically at ${row.effective_until?.toISOString()}`
            }
          });

          return cleared;
        });

        const publicView = pricingCalculatorService.resolveCustomerServicePricing(updated, now);
        pricingEventsEmitter.emitCustomerPricingUpdated(Number(row.astrologer_id), publicView);
        expiredCount += 1;
      } catch (rowErr: any) {
        logger.error(
          { err: rowErr?.message, pricingId: row.id },
          'Failed to expire astrologer pricing offer'
        );
      }
    }

    if (expiredCount > 0) {
      logger.info({ expiredCount }, 'Expired astrologer service offers cleaned up');
    }
  } catch (err: any) {
    logger.error({ err: err?.message }, 'Error during pricing offer expiry sweep');
  } finally {
    isRunning = false;
  }

  return expiredCount;
}

export function startPricingOfferExpiryWorker(intervalMs = 60000): void {
  if (timer) return;
  logger.info(`Starting Pricing Offer Expiry Worker (interval: ${intervalMs}ms)...`);
  timer = setInterval(() => {
    runPricingOfferExpirySweep().catch((err) => {
      logger.error({ err: err?.message }, 'Pricing Offer Expiry Worker tick error');
    });
  }, intervalMs);
  timer.unref();
}

export function stopPricingOfferExpiryWorker(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
    logger.info('Pricing Offer Expiry Worker stopped.');
  }
}
