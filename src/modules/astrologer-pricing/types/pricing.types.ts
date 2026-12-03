import { PricingApprovalStatus } from '@prisma/client';

export interface CustomerServicePricingView {
  serviceType: string;
  serviceCode: string;
  serviceName: string;
  serviceMasterId: number | null;
  currency: string;
  pricingUnit: string;
  basePrice: number;
  offerPrice: number | null;
  discountAmount: number;
  discountPercentage: number;
  isOfferActive: boolean;
  displayPrice: number;
  isActive: boolean;
  effectiveFrom: string | null;
  effectiveUntil: string | null;
}

export interface AstrologerServicePricingView extends CustomerServicePricingView {
  id: string;
  approvalStatus: PricingApprovalStatus;
  activeRequestId: string | null;
  pendingRequest: {
    requestId: string;
    proposedOfferPrice: number;
    discountAmount: number;
    discountPercentage: number;
    status: PricingApprovalStatus;
    submittedAt: string;
    reason: string | null;
  } | null;
}

export interface ConsultationPricingSnapshot {
  serviceType: string;
  basePrice: number;
  offerPrice: number | null;
  chargedPrice: number;
  discountAmount: number;
  discountPercentage: number;
  currency: string;
  pricingUnit: string;
  pricingType: 'APPROVED_OFFER' | 'BASE_PRICE';
  pricingRequestId: string | null;
  lockedAt: string;
}

export interface SubmitOfferPriceDto {
  serviceType: string;
  proposedOfferPrice: number;
  reason?: string;
  effectiveFrom?: string | null;
  effectiveUntil?: string | null;
}

export interface ApprovePricingRequestDto {
  remarks?: string;
  effectiveFrom?: string | null;
  effectiveUntil?: string | null;
}

export interface RejectPricingRequestDto {
  rejectionReason: string;
}

export interface PricingRequestFilter {
  status?: PricingApprovalStatus;
  astrologerId?: number;
  serviceType?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
  sortBy?: 'submittedAt_desc' | 'submittedAt_asc' | 'discount_desc';
}

export interface PricingHistoryFilter {
  astrologerId?: number;
  serviceType?: string;
  adminId?: number;
  status?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}
