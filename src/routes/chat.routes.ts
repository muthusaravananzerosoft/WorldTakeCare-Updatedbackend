import { Router } from 'express';
import { asyncHandler } from '../common/utils/async-handler.js';
import { chatController } from '../controllers/chat.controller.js';
import { env } from '../config/env.config.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { createRateLimiter } from '../middleware/rate-limit.middleware.js';
import { createUpload } from '../middleware/upload.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  blockBodySchema,
  conversationIdParamSchema,
  editMessageBodySchema,
  listConversationsQuerySchema,
  listMessagesQuerySchema,
  markReadBodySchema,
  messageIdParamSchema,
  messageIdParamBodySchema,
  openConversationBodySchema,
  reactionBodySchema,
  searchMessagesQuerySchema,
  sendMessageBodySchema,
  userIdParamSchema,
} from '../validators/chat.validation.js';

/**
 * 1:1 chat between connected members (accepted connection, no block).
 * Live delivery is Socket.io (see documentation/chat-and-calls.md); REST is
 * the history/inbox source and a send fallback.
 */
const writeLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 60 });
const uploadLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 20 });

/** Chat media: images, videos and common document types (up to CHAT_MAX_FILE_SIZE_MB). */
const chatUpload = createUpload({
  allowedMimeTypes: [
    'image/jpeg',
    'image/png',
    'image/gif',
    'image/webp',
    'video/mp4',
    'video/webm',
    'video/quicktime',
    'application/pdf',
    'text/plain',
    'text/csv',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/zip',
  ],
  maxFileSizeBytes: env.CHAT_MAX_FILE_SIZE_MB * 1024 * 1024,
});

export const chatRouter = Router();

chatRouter.use(requireAuth);

// GET /chat → same as /chat/conversations (inbox).
chatRouter.get(
  '/',
  validate({ query: listConversationsQuerySchema }),
  asyncHandler(chatController.listConversations),
);
chatRouter.get(
  '/conversations',
  validate({ query: listConversationsQuerySchema }),
  asyncHandler(chatController.listConversations),
);
chatRouter.post(
  '/conversations',
  writeLimiter,
  validate({ body: openConversationBodySchema }),
  asyncHandler(chatController.openConversation),
);
chatRouter.get(
  '/conversations/:id/messages',
  validate({ params: conversationIdParamSchema, query: listMessagesQuerySchema }),
  asyncHandler(chatController.listMessages),
);
chatRouter.post(
  '/conversations/:id/messages',
  writeLimiter,
  validate({ params: conversationIdParamSchema, body: sendMessageBodySchema }),
  asyncHandler(chatController.sendMessage),
);
chatRouter.get(
  '/conversations/:id/messages/search',
  validate({ params: conversationIdParamSchema, query: searchMessagesQuerySchema }),
  asyncHandler(chatController.searchMessages),
);
chatRouter.post(
  '/conversations/:id/attachments',
  uploadLimiter,
  validate({ params: conversationIdParamSchema }),
  chatUpload.single('file'),
  asyncHandler(chatController.uploadAttachment),
);
chatRouter.get(
  '/conversations/:id/pins',
  validate({ params: conversationIdParamSchema }),
  asyncHandler(chatController.listPins),
);
chatRouter.put(
  '/conversations/:id/pin',
  writeLimiter,
  validate({ params: conversationIdParamSchema, body: messageIdParamBodySchema }),
  asyncHandler(chatController.pinMessage),
);
chatRouter.put(
  '/conversations/:id/unpin',
  writeLimiter,
  validate({ params: conversationIdParamSchema, body: messageIdParamBodySchema }),
  asyncHandler(chatController.unpinMessage),
);
// Clear the whole conversation for the requester ("delete chat for me").
chatRouter.delete(
  '/conversations/:id',
  writeLimiter,
  validate({ params: conversationIdParamSchema }),
  asyncHandler(chatController.deleteConversation),
);
chatRouter.post(
  '/conversations/:id/read',
  writeLimiter,
  validate({ params: conversationIdParamSchema, body: markReadBodySchema }),
  asyncHandler(chatController.markRead),
);

// Protected attachment download — only the two participants may fetch files.
chatRouter.get(
  '/attachments/:id',
  validate({ params: messageIdParamSchema }),
  asyncHandler(chatController.downloadAttachment),
);


chatRouter.patch(
  '/messages/:id',
  writeLimiter,
  validate({ params: messageIdParamSchema, body: editMessageBodySchema }),
  asyncHandler(chatController.editMessage),
);
chatRouter.delete(
  '/messages/:id/all',
  writeLimiter,
  validate({ params: messageIdParamSchema }),
  asyncHandler(chatController.deleteForEveryone),
);
chatRouter.put(
  '/messages/:id/reaction',
  writeLimiter,
  validate({ params: messageIdParamSchema, body: reactionBodySchema }),
  asyncHandler(chatController.setReaction),
);
chatRouter.delete(
  '/messages/:id/reaction',
  writeLimiter,
  validate({ params: messageIdParamSchema }),
  asyncHandler(chatController.removeReaction),
);
chatRouter.delete(
  '/messages/:id',
  writeLimiter,
  validate({ params: messageIdParamSchema }),
  asyncHandler(chatController.deleteMessage),
);
chatRouter.get('/unread-count', asyncHandler(chatController.unreadCount));

chatRouter.get('/blocks', asyncHandler(chatController.listBlocks));
chatRouter.post(
  '/blocks',
  writeLimiter,
  validate({ body: blockBodySchema }),
  asyncHandler(chatController.block),
);
chatRouter.delete(
  '/blocks/:userId',
  writeLimiter,
  validate({ params: userIdParamSchema }),
  asyncHandler(chatController.unblock),
);
