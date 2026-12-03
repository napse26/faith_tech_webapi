import { getSocketIO } from '../../../realtime/socket';
import { SOCKET_ROOMS } from '../../astrologer-presence/constants/presence.constants';
import { logger } from '../../../common/utils/logger';
import { CustomerServicePricingView } from '../types/pricing.types';

export const PRICING_SOCKET_EVENTS = {
  ASTROLOGER_SUBMITTED: 'astrologer:pricing:submitted',
  ASTROLOGER_APPROVED: 'astrologer:pricing:approved',
  ASTROLOGER_REJECTED: 'astrologer:pricing:rejected',
  CUSTOMER_PRICING_UPDATED: 'customer:pricing:updated',
  ADMIN_REQUEST_CREATED: 'admin:pricing:request:created'
} as const;

export class PricingEventsEmitter {
  /**
   * Emits when an astrologer submits a new/revised offer price.
   * Sent ONLY to the astrologer's own room and admin monitoring room — NEVER to customers!
   */
  emitPricingSubmitted(params: {
    requestId: string;
    astrologerId: number;
    astrologerName: string;
    serviceType: string;
    currentBasePrice: number;
    proposedOfferPrice: number;
    discountPercentage: number;
    reason: string | null;
  }): void {
    const io = getSocketIO();
    if (!io) return;

    const payload = {
      ...params,
      status: 'PENDING',
      timestamp: new Date().toISOString()
    };

    io.to(SOCKET_ROOMS.astrologer(params.astrologerId)).emit(
      PRICING_SOCKET_EVENTS.ASTROLOGER_SUBMITTED,
      payload
    );
    io.to(SOCKET_ROOMS.adminPresence).emit(
      PRICING_SOCKET_EVENTS.ADMIN_REQUEST_CREATED,
      payload
    );

    logger.debug({ requestId: params.requestId, astrologerId: params.astrologerId }, 'Emitted pricing submitted events');
  }

  /**
   * Emits when an admin approves a pricing request.
   * Notifies astrologer, admins, AND publishes customer-facing pricing update (ONLY for approved pricing!).
   */
  emitPricingApproved(params: {
    requestId: string;
    astrologerId: number;
    serviceType: string;
    pricing: CustomerServicePricingView;
    adminRemarks: string | null;
  }): void {
    const io = getSocketIO();
    if (!io) return;

    const nowIso = new Date().toISOString();

    io.to(SOCKET_ROOMS.astrologer(params.astrologerId)).emit(
      PRICING_SOCKET_EVENTS.ASTROLOGER_APPROVED,
      {
        requestId: params.requestId,
        astrologerId: params.astrologerId,
        serviceType: params.serviceType,
        status: 'APPROVED',
        pricing: params.pricing,
        adminRemarks: params.adminRemarks,
        timestamp: nowIso
      }
    );

    io.to(SOCKET_ROOMS.adminPresence).emit(PRICING_SOCKET_EVENTS.ASTROLOGER_APPROVED, {
      requestId: params.requestId,
      astrologerId: params.astrologerId,
      serviceType: params.serviceType,
      status: 'APPROVED',
      timestamp: nowIso
    });

    // Customer-facing broadcast (safe: contains ONLY approved effective pricing)
    this.emitCustomerPricingUpdated(params.astrologerId, params.pricing);
  }

  /**
   * Emits when an admin rejects a pricing request.
   * Notifies ONLY the astrologer and admin room — NEVER broadcasts to customers!
   */
  emitPricingRejected(params: {
    requestId: string;
    astrologerId: number;
    serviceType: string;
    rejectionReason: string;
  }): void {
    const io = getSocketIO();
    if (!io) return;

    const payload = {
      requestId: params.requestId,
      astrologerId: params.astrologerId,
      serviceType: params.serviceType,
      status: 'REJECTED',
      rejectionReason: params.rejectionReason,
      timestamp: new Date().toISOString()
    };

    io.to(SOCKET_ROOMS.astrologer(params.astrologerId)).emit(
      PRICING_SOCKET_EVENTS.ASTROLOGER_REJECTED,
      payload
    );
    io.to(SOCKET_ROOMS.adminPresence).emit(
      PRICING_SOCKET_EVENTS.ASTROLOGER_REJECTED,
      payload
    );
  }

  /**
   * Publishes approved customer-facing pricing changes (e.g., on approval or offer expiration).
   */
  emitCustomerPricingUpdated(astrologerId: number, pricing: CustomerServicePricingView): void {
    const io = getSocketIO();
    if (!io) return;

    const payload = {
      astrologerId,
      service: pricing,
      timestamp: new Date().toISOString()
    };

    io.to(SOCKET_ROOMS.presenceWatch(astrologerId)).emit(
      PRICING_SOCKET_EVENTS.CUSTOMER_PRICING_UPDATED,
      payload
    );
    io.to(SOCKET_ROOMS.adminPresence).emit(
      PRICING_SOCKET_EVENTS.CUSTOMER_PRICING_UPDATED,
      payload
    );
  }
}

export const pricingEventsEmitter = new PricingEventsEmitter();
