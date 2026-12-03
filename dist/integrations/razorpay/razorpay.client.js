"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.isRazorpayConfigured = isRazorpayConfigured;
exports.getRazorpayClient = getRazorpayClient;
exports.verifyRazorpayPaymentSignature = verifyRazorpayPaymentSignature;
exports.verifyRazorpayWebhookSignature = verifyRazorpayWebhookSignature;
const crypto_1 = __importDefault(require("crypto"));
const razorpay_1 = __importDefault(require("razorpay"));
const env_1 = require("../../config/env");
let razorpayInstance = null;
/**
 * Returns true when Razorpay Key ID & Secret are configured in environment variables.
 */
function isRazorpayConfigured() {
    return Boolean(env_1.env.RAZORPAY_KEY_ID && env_1.env.RAZORPAY_KEY_SECRET);
}
/**
 * Lazily initializes and returns the singleton Razorpay SDK client.
 */
function getRazorpayClient() {
    if (!isRazorpayConfigured()) {
        throw new Error('RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET must be configured');
    }
    if (!razorpayInstance) {
        razorpayInstance = new razorpay_1.default({
            key_id: env_1.env.RAZORPAY_KEY_ID,
            key_secret: env_1.env.RAZORPAY_KEY_SECRET
        });
    }
    return razorpayInstance;
}
/**
 * Verifies Razorpay Checkout payment signature:
 * HMAC-SHA256(razorpay_order_id + "|" + razorpay_payment_id, RAZORPAY_KEY_SECRET)
 */
function verifyRazorpayPaymentSignature(razorpayOrderId, razorpayPaymentId, signature) {
    if (!env_1.env.RAZORPAY_KEY_SECRET || !razorpayOrderId || !razorpayPaymentId || !signature) {
        return false;
    }
    const expected = crypto_1.default
        .createHmac('sha256', env_1.env.RAZORPAY_KEY_SECRET)
        .update(`${razorpayOrderId}|${razorpayPaymentId}`)
        .digest('hex');
    const expectedBuf = Buffer.from(expected, 'utf8');
    const receivedBuf = Buffer.from(signature.trim(), 'utf8');
    if (expectedBuf.length !== receivedBuf.length) {
        return false;
    }
    return crypto_1.default.timingSafeEqual(expectedBuf, receivedBuf);
}
/**
 * Verifies Razorpay Webhook x-razorpay-signature header against raw unparsed body:
 * HMAC-SHA256(rawBody, RAZORPAY_WEBHOOK_SECRET)
 */
function verifyRazorpayWebhookSignature(rawBody, signatureHeader) {
    if (!env_1.env.RAZORPAY_WEBHOOK_SECRET || !signatureHeader) {
        return false;
    }
    const expected = crypto_1.default
        .createHmac('sha256', env_1.env.RAZORPAY_WEBHOOK_SECRET)
        .update(rawBody)
        .digest('hex');
    const expectedBuf = Buffer.from(expected, 'utf8');
    const receivedBuf = Buffer.from(signatureHeader.trim(), 'utf8');
    if (expectedBuf.length !== receivedBuf.length) {
        return false;
    }
    return crypto_1.default.timingSafeEqual(expectedBuf, receivedBuf);
}
