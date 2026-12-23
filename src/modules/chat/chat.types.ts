export interface CreateChatRequestDto {
  astrologerId: number;
  clientRequestId?: string;
}

export interface CustomerBasicProfileSnapshot {
  name: string;
  dob: string | null;
  gender: string | null;
  placeOfBirth: string | null;
  timeOfBirth: string | null;
}

export interface SendChatMessageDto {
  messageType?: 'TEXT' | 'IMAGE' | 'FILE' | 'VOICE' | 'PROFILE_CARD';
  text?: string;
  messageText?: string;
  attachmentId?: string;
  clientMessageId?: string;
}

export interface CreateAttachmentUploadDto {
  filename: string;
  mimeType: string;
  sizeBytes: number;
  mediaType: 'IMAGE' | 'FILE' | 'VOICE';
  durationSeconds?: number;
  headerBase64?: string;
  magicBytesHex?: string;
}

export interface UploadChatAttachmentDto {
  filename: string;
  mimeType: string;
  mediaType: 'IMAGE' | 'FILE' | 'VOICE';
  fileBase64: string;
  durationSeconds?: number;
}

export interface AdminRefundChatSessionDto {
  amount: number;
  reason: string;
  idempotencyKey?: string;
}

export interface ChatSessionFilter {
  page?: number;
  limit?: number;
  status?: string;
}

export interface ChatMessageFilter {
  page?: number;
  limit?: number;
  before?: string;
  after?: string;
}
