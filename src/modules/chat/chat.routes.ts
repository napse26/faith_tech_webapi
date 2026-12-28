import { Router } from 'express';
import { chatController } from './chat.controller';
import { authenticateCustomer } from '../../common/middleware/auth.middleware';
import { validate } from '../../common/middleware/validate';
import {
  createChatRequestSchema,
  sendChatMessageSchema,
  createAttachmentUploadSchema,
  uploadChatAttachmentSchema,
  endChatSessionSchema
} from './chat.schemas';

const router = Router();

router.use(authenticateCustomer);

// 1. Request chat with an astrologer
router.post('/requests', validate({ body: createChatRequestSchema }), chatController.requestChat);
router.get('/requests/:sessionId', chatController.getSessionDetails);
router.post('/requests/:sessionId/cancel', chatController.cancelRequest);

// 2. Chat sessions lifecycle
router.get('/active', chatController.getActiveSession);
router.get('/sessions', chatController.listCustomerSessions);
router.get('/sessions/:sessionId', chatController.getSessionDetails);
router.post('/sessions/:sessionId/reconnect', chatController.reconnectSession);
router.get('/sessions/:sessionId/summary', chatController.getSessionSummary);
router.post('/sessions/:sessionId/read', chatController.markMessagesRead);
router.post('/sessions/:sessionId/read-cursor', chatController.markMessagesRead);
router.post('/sessions/:sessionId/pause', chatController.pauseSession);
router.post('/sessions/:sessionId/resume', chatController.resumeSession);
router.post('/sessions/:sessionId/end', validate({ body: endChatSessionSchema }), chatController.endSession);

// 3. Messages & attachments
router.get('/sessions/:sessionId/messages', chatController.getMessages);
router.post('/sessions/:sessionId/messages', validate({ body: sendChatMessageSchema }), chatController.sendMessage);
router.post('/sessions/:sessionId/attachments/upload-url', validate({ body: createAttachmentUploadSchema }), chatController.createAttachmentUpload);
router.post('/sessions/:sessionId/attachments/upload', validate({ body: uploadChatAttachmentSchema }), chatController.uploadAttachment);

// 4. User-wise Chat Transaction History
router.get('/transactions', chatController.getChatTransactions);

export const chatRoutes = router;
