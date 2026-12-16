export type Money = number | string;

export type WalletAccountType = 'REAL' | 'PROMOTIONAL' | 'REFUND';

export interface WalletAccountSummary {
  real: number;
  promotional: number;
  refund: number;
}

export interface WalletMutationInput {
  userId: bigint;
  amount: number;
  transactionType:
    | 'CREDIT'
    | 'DEBIT'
    | 'TOPUP'
    | 'CHAT_DEBIT'
    | 'CHAT_REFUND'
    | 'CONSULTATION_DEBIT'
    | 'ADMIN_CREDIT'
    | 'ADMIN_DEBIT'
    | 'REFUND'
    | 'BOOKING_REFUND';
  referenceNo?: string;
  referenceType?: string;
  referenceId?: string;
  idempotencyKey?: string;
  remarks?: string;
  targetAccountType?: WalletAccountType; // For deposits: REAL, PROMOTIONAL, or REFUND
}

export interface WalletMutationResult {
  walletId: number;
  transactionId: number;
  balanceBefore: number;
  balanceAfter: number;
  amount: number;
  transactionType: string;
  referenceNo: string;
  duplicate: boolean;
  allocations?: Array<{
    accountType: string;
    amount: number;
  }>;
}

export interface WalletOverviewResponse {
  wallet_id: number;
  user_id: number;
  currency: string;
  total_balance: number;
  available_balance: number;
  held_balance: number;
  status: string;
  accounts: WalletAccountSummary;
  active_holds_count: number;
  active_credit_lots_count: number;
  updated_at?: string;
}

export interface WalletBalanceResponse {
  wallet_id: number;
  user_id: number;
  currency: 'INR';
  total_balance: number;
  available_balance: number;
  held_balance: number;
  accounts: WalletAccountSummary;
  updated_at?: string;
}

export interface WalletTransactionFilter {
  page?: number;
  limit?: number;
  type?: string;
  status?: string;
  startDate?: string;
  endDate?: string;
}

export interface CreateTopupOrderDto {
  amount?: number;
  planId?: string;
  currency?: string;
  paymentGateway?: 'RAZORPAY';
}

export interface VerifyTopupInternalOptions {
  /** Internal flag set ONLY by cryptographically verified gateway webhooks or server-to-server Razorpay API polls. Never derived from client request body. */
  trustedServerVerification?: boolean;
}

export interface VerifyTopupDto {
  orderId?: string;
  order_id?: string;
  gatewayOrderId?: string;
  gateway_order_id?: string;
  razorpay_order_id?: string;
  paymentId?: string;
  payment_id?: string;
  gatewayPaymentId?: string;
  gateway_payment_id?: string;
  razorpay_payment_id?: string;
  signature?: string;
  razorpay_signature?: string;
  amount?: number;
  idempotencyKey?: string;
  idempotency_key?: string;
}

export interface CreateHoldDto {
  amount: number;
  consultationId?: string;
  holdReference?: string;
  reason?: string;
  expiresInMinutes?: number;
}

export interface CaptureHoldDto {
  actualAmount: number;
  reason?: string;
}

export interface ReleaseHoldDto {
  reason?: string;
}

export interface CreateRefundRequestDto {
  transactionId?: number | string;
  amount: number;
  reason: string;
}

export interface AdminAdjustmentDto {
  amount: number;
  accountType?: WalletAccountType;
  reason: string;
  referenceNo?: string;
}
