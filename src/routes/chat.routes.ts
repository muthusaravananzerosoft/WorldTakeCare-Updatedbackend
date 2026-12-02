import { Router } from 'express';
import { asyncHandler } from '../common/utils/async-handler.js';
import { chatController } from '../controllers/chat.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { createRateLimiter } from '../middleware/rate-limit.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  blockBodySchema,
  conversationIdParamSchema,
  listConversationsQuerySchema,
  listMessagesQuerySchema,
  markReadBodySchema,
  messageIdParamSchema,
  openConversationBodySchema,
  sendMessageBodySchema,
  userIdParamSchema,
} from '../validators/chat.validation.js';

/**
 * 1:1 chat between connected members (accepted connection, no block).
 * Live delivery is Socket.io (see documentation/chat-and-calls.md); REST is
 * the history/inbox source and a send fallback.
 */
const writeLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 60 });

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
chatRouter.post(
  '/conversations/:id/read',
  writeLimiter,
  validate({ params: conversationIdParamSchema, body: markReadBodySchema }),
  asyncHandler(chatController.markRead),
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
