import { z } from 'zod';

export const createChatRequestSchema = z.object({
  astrologerId: z.coerce.number().int().positive('Valid astrologerId is required'),
  clientRequestId: z.string().max(100).optional()
});

export const sendChatMessageSchema = z.object({
  messageType: z.enum(['TEXT', 'IMAGE', 'FILE', 'VOICE', 'KUNDLI_PDF', 'PROFILE_CARD']).default('TEXT'),
  text: z.string().max(5000, 'Message text maximum 5000 characters').optional(),
  messageText: z.string().max(5000, 'Message text maximum 5000 characters').optional(),
  attachmentId: z.string().uuid().optional(),
  clientMessageId: z.string().max(100).optional()
}).refine(data => {
  const content = data.text || data.messageText;
  if (data.messageType === 'TEXT' || data.messageType === 'PROFILE_CARD') {
    return !!(content && content.trim().length > 0);
  }
  return !!data.attachmentId;
}, {
  message: 'Text message requires text content; media message requires attachmentId',
  path: ['text']
});

export const createAttachmentUploadSchema = z.object({
  filename: z.string().min(1).max(255),
  mimeType: z.string().min(1).max(150),
  sizeBytes: z.number().int().positive().max(15728640, 'Maximum file size is 15MB'),
  mediaType: z.enum(['IMAGE', 'FILE', 'VOICE']),
  durationSeconds: z.number().int().positive().max(600).optional(),
  headerBase64: z.string().max(4096).optional(),
  magicBytesHex: z.string().max(2048).optional()
});

export const uploadChatAttachmentSchema = z.object({
  filename: z.string().trim().min(1).max(255),
  mimeType: z.string().trim().min(1).max(150),
  mediaType: z.enum(['IMAGE', 'FILE', 'VOICE']),
  fileBase64: z.string().min(16, 'Invalid file content'),
  durationSeconds: z.number().int().positive().max(600).optional()
});

export const adminRefundChatSessionSchema = z.object({
  amount: z.coerce.number().positive('Refund amount must be greater than 0'),
  reason: z.string().trim().min(5, 'Audit reason (min 5 characters) is required').max(500),
  idempotencyKey: z.string().trim().min(4).max(120).optional()
});

export const rejectChatRequestSchema = z.object({
  reason: z.string().max(200).optional()
});

export const endChatSessionSchema = z.object({
  reason: z.string().max(100).optional()
});
