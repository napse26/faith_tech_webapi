import crypto from 'crypto';

// Provide minimal required env vars before importing env/razorpay.client
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://localhost:5432/test';
process.env.JWT_ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET || 'a'.repeat(32);
process.env.OTP_HMAC_SECRET =
  process.env.OTP_HMAC_SECRET || 'b'.repeat(32);
process.env.RAZORPAY_KEY_ID = 'rzp_test_unit_key';
process.env.RAZORPAY_KEY_SECRET = 'rzp_test_unit_secret_12345';
process.env.RAZORPAY_WEBHOOK_SECRET = 'rzp_wh_unit_secret_67890';

import {
  isRazorpayConfigured,
  verifyRazorpayPaymentSignature,
  verifyRazorpayWebhookSignature
} from '../../src/integrations/razorpay/razorpay.client';

describe('Razorpay Backend Client & Signature Verification', () => {
  it('reports configured when RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are set', () => {
    expect(isRazorpayConfigured()).toBe(true);
  });

  it('accepts a valid Razorpay payment HMAC-SHA256 signature and rejects tampered ones', () => {
    const orderId = 'order_Q123456789';
    const paymentId = 'pay_P987654321';
    const validSig = crypto
      .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET!)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');

    expect(verifyRazorpayPaymentSignature(orderId, paymentId, validSig)).toBe(true);
    expect(verifyRazorpayPaymentSignature(orderId, paymentId, 'tampered_sig')).toBe(false);
    expect(verifyRazorpayPaymentSignature(orderId, 'pay_OTHER', validSig)).toBe(false);
    expect(verifyRazorpayPaymentSignature(orderId, paymentId, '')).toBe(false);
  });

  it('accepts a valid Razorpay webhook HMAC-SHA256 signature and rejects tampered bodies', () => {
    const rawBody = Buffer.from(JSON.stringify({ event: 'payment.captured', amount: 50000 }));
    const validSig = crypto
      .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET!)
      .update(rawBody)
      .digest('hex');

    expect(verifyRazorpayWebhookSignature(rawBody, validSig)).toBe(true);
    expect(
      verifyRazorpayWebhookSignature(
        Buffer.from(JSON.stringify({ event: 'payment.captured', amount: 99999 })),
        validSig
      )
    ).toBe(false);
    expect(verifyRazorpayWebhookSignature(rawBody, 'wrong_signature')).toBe(false);
  });
});
