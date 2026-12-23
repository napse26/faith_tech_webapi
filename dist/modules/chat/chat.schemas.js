"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.endChatSessionSchema = exports.rejectChatRequestSchema = exports.adminRefundChatSessionSchema = exports.uploadChatAttachmentSchema = exports.createAttachmentUploadSchema = exports.sendChatMessageSchema = exports.createChatRequestSchema = void 0;
const zod_1 = require("zod");
exports.createChatRequestSchema = zod_1.z.object({
    astrologerId: zod_1.z.coerce.number().int().positive('Valid astrologerId is required'),
    clientRequestId: zod_1.z.string().max(100).optional()
});
exports.sendChatMessageSchema = zod_1.z.object({
    messageType: zod_1.z.enum(['TEXT', 'IMAGE', 'FILE', 'VOICE', 'KUNDLI_PDF', 'PROFILE_CARD']).default('TEXT'),
    text: zod_1.z.string().max(5000, 'Message text maximum 5000 characters').optional(),
    messageText: zod_1.z.string().max(5000, 'Message text maximum 5000 characters').optional(),
    attachmentId: zod_1.z.string().uuid().optional(),
    clientMessageId: zod_1.z.string().max(100).optional()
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
exports.createAttachmentUploadSchema = zod_1.z.object({
    filename: zod_1.z.string().min(1).max(255),
    mimeType: zod_1.z.string().min(1).max(150),
    sizeBytes: zod_1.z.number().int().positive().max(15728640, 'Maximum file size is 15MB'),
    mediaType: zod_1.z.enum(['IMAGE', 'FILE', 'VOICE']),
    durationSeconds: zod_1.z.number().int().positive().max(600).optional(),
    headerBase64: zod_1.z.string().max(4096).optional(),
    magicBytesHex: zod_1.z.string().max(2048).optional()
});
exports.uploadChatAttachmentSchema = zod_1.z.object({
    filename: zod_1.z.string().trim().min(1).max(255),
    mimeType: zod_1.z.string().trim().min(1).max(150),
    mediaType: zod_1.z.enum(['IMAGE', 'FILE', 'VOICE']),
    fileBase64: zod_1.z.string().min(16, 'Invalid file content'),
    durationSeconds: zod_1.z.number().int().positive().max(600).optional()
});
exports.adminRefundChatSessionSchema = zod_1.z.object({
    amount: zod_1.z.coerce.number().positive('Refund amount must be greater than 0'),
    reason: zod_1.z.string().trim().min(5, 'Audit reason (min 5 characters) is required').max(500),
    idempotencyKey: zod_1.z.string().trim().min(4).max(120).optional()
});
exports.rejectChatRequestSchema = zod_1.z.object({
    reason: zod_1.z.string().max(200).optional()
});
exports.endChatSessionSchema = zod_1.z.object({
    reason: zod_1.z.string().max(100).optional()
});
