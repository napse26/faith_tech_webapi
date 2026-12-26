import { z } from 'zod';

export const devoteeDetailSchema = z.object({
  name: z.string().min(2).max(100),
  relationship: z.string().max(50).optional(),
  gender: z.enum(['MALE', 'FEMALE', 'OTHER']).optional(),
  gotra: z.string().max(50).optional(),
  rashi: z.string().max(50).optional(),
  nakshatra: z.string().max(50).optional(),
  dateOfBirth: z.string().optional()
});

export const sankalpDetailSchema = z.object({
  sankalpPurpose: z.string().min(2).max(200),
  kuldeviDevta: z.string().max(100).optional(),
  wishes: z.string().max(500).optional(),
  familyGotra: z.string().max(50).optional(),
  specialInstructions: z.string().max(500).optional()
});

export const addonSelectionSchema = z.object({
  addonId: z.string().uuid(),
  quantity: z.number().int().min(1).max(20)
});

export const generateQuoteSchema = z.object({
  poojaId: z.string().uuid(),
  packageId: z.string().uuid(),
  slotId: z.string().uuid().optional(),
  isScheduled: z.boolean().default(true).optional(),
  preferredDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD').optional(),
  preferredTime: z.string().max(30).optional(),
  deliveryMode: z.enum(['ONLINE', 'TEMPLE', 'HOME']).default('ONLINE'),
  addons: z.array(addonSelectionSchema).optional(),
  devotees: z.array(devoteeDetailSchema).min(1, 'At least 1 devotee is required'),
  sankalpDetails: sankalpDetailSchema.optional()
});

export const addCheckoutFamilyMemberSchema = z.object({
  personName: z.string().min(2).max(100),
  relationship: z.string().max(50).default('FAMILY_MEMBER').optional(),
  gender: z.enum(['MALE', 'FEMALE', 'OTHER']).optional(),
  dateOfBirth: z.string().optional(),
  timeOfBirth: z.string().optional(),
  placeOfBirth: z.string().max(200).optional(),
  gotra: z.string().max(50).optional(),
  rashi: z.string().max(50).optional()
});

export const createBookingSchema = z.object({
  quoteId: z.string().uuid(),
  customerAddress: z.string().max(500).optional()
});

export const rescheduleBookingSchema = z.object({
  newSlotId: z.string().uuid(),
  reason: z.string().max(500).optional()
});

export const cancelBookingSchema = z
  .object({
    reason: z.string().min(3).max(500).optional(),
    cancellationReason: z.string().min(3).max(500).optional(),
    refundMethod: z.enum(['BANK_ACCOUNT', 'WALLET']).optional(),
    idempotencyKey: z.string().max(150).optional()
  })
  .refine((d) => Boolean(d.reason || d.cancellationReason), {
    message: 'Cancellation reason is required',
    path: ['reason']
  });

export const simulatePaymentSchema = z
  .object({
    paymentMethod: z
      .string()
      .trim()
      .toUpperCase()
      .pipe(z.enum(['WALLET', 'RAZORPAY']))
      .default('WALLET'),
    transactionId: z.string().trim().max(150).optional(),
    razorpayOrderId: z.string().trim().max(150).optional(),
    razorpay_order_id: z.string().trim().max(150).optional(),
    razorpayPaymentId: z.string().trim().max(150).optional(),
    razorpay_payment_id: z.string().trim().max(150).optional(),
    razorpaySignature: z.string().trim().max(255).optional(),
    razorpay_signature: z.string().trim().max(255).optional()
  })
  .transform((d) => ({
    paymentMethod: d.paymentMethod,
    transactionId: d.transactionId,
    razorpayOrderId: d.razorpayOrderId || d.razorpay_order_id,
    razorpayPaymentId: d.razorpayPaymentId || d.razorpay_payment_id,
    razorpaySignature: d.razorpaySignature || d.razorpay_signature
  }));

export const bookingFeedbackSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().max(500).optional()
});

export const poojaProcessStepSchema = z.object({
  stepNumber: z.number().int().positive(),
  title: z.string().min(2).max(150),
  description: z.string().min(5),
  significance: z.string().optional(),
  duration: z.string().optional()
});

// Admin Schemas
export const createPoojaSchema = z.object({
  categoryId: z.number().int().positive(),
  title: z.string().min(3).max(200),
  slug: z.string().min(3).max(250),
  shortDescription: z.string().max(500).optional(),
  description: z.string().optional(),
  significance: z.string().optional(),
  benefits: z.array(z.string()).optional(),
  ritualSteps: z.array(z.string()).optional(),
  poojaProcess: z.array(poojaProcessStepSchema).optional(),
  totalParticipants: z.number().int().min(0).optional(),
  samagriInfo: z.string().optional(),
  instructions: z.string().optional(),
  supportedLanguages: z.array(z.string()).optional(),
  deliveryModes: z.array(z.string()).optional(),
  templeName: z.string().max(200).nullable().optional(),
  templeLocation: z.string().max(200).nullable().optional(),
  imageUrl: z.string().max(500).nullable().optional(),
  bannerUrl: z.string().max(500).nullable().optional(),
  durationMinutes: z.number().int().positive().optional(),
  leadTimeHours: z.number().int().min(0).optional(),
  cancellationPolicy: z.string().optional(),
  cancellationCutoffHours: z.number().int().min(0).optional(),
  rescheduleCutoffHours: z.number().int().min(0).optional(),
  status: z.enum(['DRAFT', 'PUBLISHED', 'HIDDEN', 'INACTIVE', 'ARCHIVED']).default('DRAFT').optional(),
  isFeatured: z.boolean().default(false).optional(),
  isScheduled: z.boolean().default(true).optional(),
  tag: z.string().max(100).nullable().optional(),
  rating: z.number().min(1).max(5).optional(),
  totalReviews: z.number().int().min(0).optional(),
  galleryImages: z.array(z.object({ url: z.string(), title: z.string().optional().default('') })).optional(),
  whyPerformItems: z
    .array(
      z.object({
        id: z.string().optional(),
        title: z.string().min(1),
        description: z.string().optional().default(''),
        iconKey: z.string().optional().default('shield'),
      })
    )
    .optional(),
  includedItems: z
    .array(
      z.object({
        icon: z.string().optional().default('✨'),
        title: z.string().min(1),
        description: z.string().optional().default(''),
      })
    )
    .optional(),
  aboutMandir: z.string().nullable().optional(),
  aboutBhagwan: z.string().nullable().optional(),
  primaryPriestId: z.string().uuid().nullable().optional(),
  liveStreamingAvailable: z.boolean().default(true).optional(),
  packages: z
    .array(
      z.object({
        packageId: z.string().uuid().optional(),
        packageCode: z.string().optional().default('INDIVIDUAL'),
        title: z.string().min(1).max(150),
        description: z.string().nullable().optional(),
        price: z.coerce.number().positive(),
        discountPrice: z.coerce.number().positive().nullable().optional(),
        durationMinutes: z.coerce.number().int().positive().optional(),
        maxDevotees: z.coerce.number().int().positive().optional().default(1),
        samagriIncluded: z.boolean().optional().default(true),
        priestLevel: z.string().optional().default('SENIOR_ACHARYA'),
        deliveryMode: z.string().optional().default('ONLINE'),
      })
    )
    .optional(),
  slots: z
    .array(
      z.object({
        slotId: z.string().uuid().optional(),
        slotDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        startTime: z.string().min(4).max(8),
        endTime: z.string().min(4).max(8),
        maxCapacity: z.coerce.number().int().positive().optional().default(10),
      })
    )
    .optional(),
  faqs: z
    .array(
      z.object({
        faqId: z.string().uuid().optional(),
        question: z.string().min(2).max(300),
        answer: z.string().min(1),
      })
    )
    .optional(),
});

export const updatePoojaSchema = createPoojaSchema.partial();

export const createPoojaPackageSchema = z.object({
  packageCode: z.enum(['INDIVIDUAL', 'PARTNER', 'FAMILY', 'JOINT_FAMILY_BHOG']).or(z.string()).optional(),
  title: z.string().min(2).max(150),
  description: z.string().optional(),
  price: z.number().positive(),
  discountPrice: z.number().positive().optional(),
  currency: z.string().default('INR').optional(),
  durationMinutes: z.number().int().positive().optional(),
  maxDevotees: z.number().int().positive().default(4).optional(),
  samagriIncluded: z.boolean().default(true).optional(),
  priestLevel: z.string().default('SENIOR_ACHARYA').optional(),
  deliveryMode: z.enum(['ONLINE', 'TEMPLE', 'HOME']).default('ONLINE').optional()
});

export const updatePoojaPackageSchema = createPoojaPackageSchema.partial().extend({
  isActive: z.boolean().optional()
});

export const createPoojaAddonSchema = z.object({
  title: z.string().min(2).max(150),
  description: z.string().optional(),
  price: z.number().positive(),
  maxQuantity: z.number().int().positive().default(10).optional()
});

export const updatePoojaAddonSchema = createPoojaAddonSchema.partial().extend({
  isActive: z.boolean().optional()
});

export const bulkCreateSlotsSchema = z.object({
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD'),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD'),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'Format HH:mm'),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'Format HH:mm'),
  maxCapacity: z.number().int().positive().default(5).optional(),
  timezone: z.string().default('Asia/Kolkata').optional()
});

export const adminAssignPriestSchema = z.object({
  priestId: z.string().uuid(),
  notes: z.string().max(500).optional()
});

export const adminUpdateBookingStatusSchema = z.object({
  status: z.enum(['CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'REFUNDED']),
  reason: z.string().max(500).optional()
});

export const adminSetLiveSessionSchema = z.object({
  liveStreamUrl: z.string().url().max(500),
  liveStreamNotes: z.string().max(1000).optional()
});

export const adminProcessRefundSchema = z.object({
  refundAmount: z.number().positive(),
  reason: z.string().max(500).optional()
});
