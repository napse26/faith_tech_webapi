import { RefundMaximumPolicy, RefundMethod, RefundStatus } from '@prisma/client';

export interface RefundConfigurationView {
  id: string;
  bankRefund: {
    enabled: boolean;
    minimumAmount: number;
    maximumAmount: number;
    maximumPolicy: RefundMaximumPolicy;
    processingMode: string;
    processingDays: number;
    currency: string;
  };
  walletRefund: {
    enabled: boolean;
    minimumAmount: number;
    maximumAmount: number;
    maximumPolicy: RefundMaximumPolicy;
    processingMode: string;
    currency: string;
  };
  currency: string;
  updatedBy: number | null;
  updatedAt: string;
}

export interface UpdateRefundConfigurationDto {
  bankRefund?: {
    enabled?: boolean;
    minimumAmount?: number;
    maximumAmount?: number;
    maximumPolicy?: RefundMaximumPolicy;
    processingMode?: string;
    processingDays?: number;
  };
  walletRefund?: {
    enabled?: boolean;
    minimumAmount?: number;
    maximumAmount?: number;
    maximumPolicy?: RefundMaximumPolicy;
    processingMode?: string;
  };
  currency?: string;
  remarks?: string;
}

export interface RefundOptionEvaluation {
  method: RefundMethod;
  eligible: boolean;
  minimumAmount?: number;
  maximumAmount?: number;
  refundAmount?: number;
  immediateAmount?: number;
  remainingAmount?: number;
  requiresAdminReview?: boolean;
  isSplitRefund?: boolean;
  processingMode?: string;
  estimatedDays?: number;
  reasonCode?: string;
  message?: string;
}

export interface BookingRefundCalculation {
  bookingId: string;
  bookingNumber: string;
  bookingStatus: string;
  paidAmount: number;
  cancellationFee: number;
  cancellationPenaltyPercentage: number;
  eligibleRefundAmount: number;
  hoursUntilSlot: number | null;
  cutoffHours: number;
  currency: string;
  refundOptions: RefundOptionEvaluation[];
}

export interface CancelBookingWithRefundDto {
  cancellationReason?: string;
  reason?: string;
  refundMethod?: RefundMethod;
  idempotencyKey?: string;
}

export interface AdminRefundFilter {
  method?: RefundMethod;
  status?: RefundStatus;
  customerId?: number;
  bookingId?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}
