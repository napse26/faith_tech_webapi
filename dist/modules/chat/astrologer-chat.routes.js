"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.astrologerChatRoutes = void 0;
const express_1 = require("express");
const astrologer_chat_controller_1 = require("./astrologer-chat.controller");
const chat_controller_1 = require("./chat.controller");
const auth_middleware_1 = require("../../common/middleware/auth.middleware");
const validate_1 = require("../../common/middleware/validate");
const chat_schemas_1 = require("./chat.schemas");
const router = (0, express_1.Router)();
router.use(auth_middleware_1.authenticateAstrologer, auth_middleware_1.requireSelectedAstrologer);
// 1. Astrologer incoming request management
router.get('/requests', astrologer_chat_controller_1.astrologerChatController.getPendingRequests);
router.post('/requests/:sessionId/accept', astrologer_chat_controller_1.astrologerChatController.acceptRequest);
router.post('/requests/:sessionId/reject', (0, validate_1.validate)({ body: chat_schemas_1.rejectChatRequestSchema }), astrologer_chat_controller_1.astrologerChatController.rejectRequest);
// 2. Astrologer chat sessions
router.get('/active', astrologer_chat_controller_1.astrologerChatController.getActiveSession);
router.get('/sessions', astrologer_chat_controller_1.astrologerChatController.listAstrologerSessions);
router.get('/sessions/:sessionId', chat_controller_1.chatController.getSessionDetails);
router.post('/sessions/:sessionId/reconnect', chat_controller_1.chatController.reconnectSession);
router.get('/sessions/:sessionId/summary', chat_controller_1.chatController.getSessionSummary);
router.post('/sessions/:sessionId/read', astrologer_chat_controller_1.astrologerChatController.markMessagesRead);
router.post('/sessions/:sessionId/read-cursor', astrologer_chat_controller_1.astrologerChatController.markMessagesRead);
router.post('/sessions/:sessionId/end', (0, validate_1.validate)({ body: chat_schemas_1.endChatSessionSchema }), astrologer_chat_controller_1.astrologerChatController.endSession);
// 3. Astrologer messages & attachments
router.get('/sessions/:sessionId/messages', chat_controller_1.chatController.getMessages);
router.post('/sessions/:sessionId/messages', (0, validate_1.validate)({ body: chat_schemas_1.sendChatMessageSchema }), chat_controller_1.chatController.sendMessage);
router.post('/sessions/:sessionId/attachments/upload-url', (0, validate_1.validate)({ body: chat_schemas_1.createAttachmentUploadSchema }), chat_controller_1.chatController.createAttachmentUpload);
router.post('/sessions/:sessionId/attachments/upload', (0, validate_1.validate)({ body: chat_schemas_1.uploadChatAttachmentSchema }), chat_controller_1.chatController.uploadAttachment);
exports.astrologerChatRoutes = router;
