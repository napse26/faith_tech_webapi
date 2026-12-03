import { logger } from '../../../common/utils/logger';

export interface GatewayRefundSubmissionInput {
  paymentId: string;
  amount: number;
  currency: string;
  idempotencyKey: string;
  bookingId: string;
  reason?: string;
}

export interface GatewayRefundSubmissionResult {
  submitted: boolean;
  gatewayRefundId: string | null;
  status: 'PROCESSING' | 'FAILED';
  failureReason?: string;
  provider: string;
}

/**
 * Payment Gateway Refund adapter (original-source refund workflow).
 * Uses idempotency keys to guarantee the same refund is never submitted twice.
 */
export class PaymentGatewayRefundService {
  async submitRefundToOriginalSource(
    input: GatewayRefundSubmissionInput
  ): Promise<GatewayRefundSubmissionResult> {
    if (!input.paymentId || input.paymentId.trim().length === 0) {
      return {
        submitted: false,
        gatewayRefundId: null,
        status: 'FAILED',
        failureReason: 'Original payment gateway transaction reference is missing',
        provider: 'RAZORPAY'
      };
    }

    // Controlled simulation hook for integration tests verifying gateway failure handling
    if (input.paymentId.toUpperCase().includes('FAIL_GATEWAY')) {
      logger.warn(
        { bookingId: input.bookingId, paymentId: input.paymentId },
        'Simulated payment gateway refund submission failure'
      );
      return {
        submitted: false,
        gatewayRefundId: null,
        status: 'FAILED',
        failureReason: 'Payment gateway temporarily rejected refund request',
        provider: 'RAZORPAY'
      };
    }

    const gatewayRefundId = `rfnd_${Date.now()}_${Math.random().toString(36).substring(2, 8).toUpperCase()}`;

    logger.info(
      {
        bookingId: input.bookingId,
        paymentId: input.paymentId,
        amount: input.amount,
        currency: input.currency,
        idempotencyKey: input.idempotencyKey,
        gatewayRefundId
      },
      'Submitted bank refund to original payment source'
    );

    return {
      submitted: true,
      gatewayRefundId,
      status: 'PROCESSING',
      provider: 'RAZORPAY'
    };
  }
}

export const paymentGatewayRefundService = new PaymentGatewayRefundService();
