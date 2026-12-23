import { Router } from 'express';
import { astrologerChatController } from './astrologer-chat.controller';
import { chatController } from './chat.controller';
import {
  authenticateAstrologer,
  requireSelectedAstrologer
} from '../../common/middleware/auth.middleware';
import { validate } from '../../common/middleware/validate';
import {
  rejectChatRequestSchema,
  endChatSessionSchema,
  sendChatMessageSchema,
  createAttachmentUploadSchema,
  uploadChatAttachmentSchema
} from './chat.schemas';

const router = Router();

router.use(authenticateAstrologer, requireSelectedAstrologer);

// 1. Astrologer incoming request management
router.get('/requests', astrologerChatController.getPendingRequests);
router.post('/requests/:sessionId/accept', astrologerChatController.acceptRequest);
router.post('/requests/:sessionId/reject', validate({ body: rejectChatRequestSchema }), astrologerChatController.rejectRequest);

// 2. Astrologer chat sessions
router.get('/active', astrologerChatController.getActiveSession);
router.get('/sessions', astrologerChatController.listAstrologerSessions);
router.get('/sessions/:sessionId', chatController.getSessionDetails);
router.post('/sessions/:sessionId/reconnect', chatController.reconnectSession);
router.get('/sessions/:sessionId/summary', chatController.getSessionSummary);
router.post('/sessions/:sessionId/read', astrologerChatController.markMessagesRead);
router.post('/sessions/:sessionId/read-cursor', astrologerChatController.markMessagesRead);
router.post('/sessions/:sessionId/end', validate({ body: endChatSessionSchema }), astrologerChatController.endSession);

// 3. Astrologer messages & attachments
router.get('/sessions/:sessionId/messages', chatController.getMessages);
router.post('/sessions/:sessionId/messages', validate({ body: sendChatMessageSchema }), chatController.sendMessage);
router.post('/sessions/:sessionId/attachments/upload-url', validate({ body: createAttachmentUploadSchema }), chatController.createAttachmentUpload);
router.post('/sessions/:sessionId/attachments/upload', validate({ body: uploadChatAttachmentSchema }), chatController.uploadAttachment);

export const astrologerChatRoutes = router;
