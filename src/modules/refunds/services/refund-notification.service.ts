import { RefundMethod, RefundStatus } from '@prisma/client';
import { getSocketIO } from '../../../realtime/socket';
import { SOCKET_ROOMS } from '../../astrologer-presence/constants/presence.constants';
import { logger } from '../../../common/utils/logger';
import { pushNotificationService } from '../../notifications/push-notification.service';

export const REFUND_NOTIFICATION_EVENTS = {
  SUBMITTED: 'refund:submitted',
  APPROVED: 'refund:approved',
  PROCESSING: 'refund:processing',
  WALLET_CREDITED: 'refund:wallet_credited',
  BANK_SUCCESS: 'refund:bank_success',
  FAILED: 'refund:failed',
  REJECTED: 'refund:rejected',
  PARTIAL_SETTLEMENT_PENDING: 'refund:partial_settlement_pending'
} as const;

export class RefundNotificationService {
  notifyCustomer(params: {
    customerId: bigint | number;
    event: (typeof REFUND_NOTIFICATION_EVENTS)[keyof typeof REFUND_NOTIFICATION_EVENTS];
    refundId: string;
    bookingId: string;
    refundMethod: RefundMethod;
    status: RefundStatus;
    amount: number;
    processedAmount?: number;
    remainingAmount?: number;
    currency?: string;
    message: string;
    reason?: string | null;
  }): void {
    const io = getSocketIO();
    const payload = {
      refundId: params.refundId,
      bookingId: params.bookingId,
      refundMethod: params.refundMethod,
      status: params.status,
      amount: params.amount,
      processedAmount: params.processedAmount ?? 0,
      remainingAmount: params.remainingAmount ?? 0,
      currency: params.currency || 'INR',
      message: params.message,
      reason: params.reason ?? null,
      timestamp: new Date().toISOString()
    };

    logger.info(
      { customerId: params.customerId.toString(), event: params.event, refundId: params.refundId, status: params.status },
      'Dispatching refund status notification'
    );

    void pushNotificationService.sendToUser(BigInt(params.customerId), {
      title: 'Refund Status Update',
      body: params.message,
      channelId: 'alerts',
      data: {
        type: 'REFUND_UPDATE',
        refundId: params.refundId,
        bookingId: params.bookingId,
        status: params.status,
      },
    });

    if (!io) return;

    io.to(`user:${params.customerId.toString()}`).emit(params.event, payload);
    io.to(SOCKET_ROOMS.customer(params.customerId)).emit(params.event, payload);
    io.to(SOCKET_ROOMS.adminPresence).emit(params.event, {
      ...payload,
      customerId: Number(params.customerId)
    });
  }
}

export const refundNotificationService = new RefundNotificationService();
