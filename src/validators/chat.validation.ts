import { z } from 'zod';

const id = z.coerce.number().int().positive('A valid id is required');
const bodyId = z.number().int().positive('A valid id is required');

/** Client temp id (UUID or similar) echoed back for optimistic UI + idempotent retries. */
export const clientMsgIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/, 'clientMsgId may only contain letters, digits, _ and -');

// Hard upper bound before sanitising; the configured CHAT_MESSAGE_MAX_LENGTH is enforced in the service.
const text = z.string().min(1, 'Message cannot be empty').max(10_000, 'Message is too long');

export const conversationIdParamSchema = z.object({ id });
export const messageIdParamSchema = z.object({ id });
export const userIdParamSchema = z.object({ userId: id });

export const openConversationBodySchema = z.object({ userId: bodyId });

export const listConversationsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const listMessagesQuerySchema = z
  .object({
    before: id.optional(),
    after: z.coerce.number().int().min(0).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(30),
  })
  .refine((q) => q.before === undefined || q.after === undefined, {
    message: 'Use either before or after, not both',
  });

export const sendMessageBodySchema = z
  .object({
    /** Caption for media messages; required for text. */
    text: text.optional(),
    /** From POST /conversations/:id/attachments — makes this a media message. */
    attachmentId: bodyId.optional(),
    clientMsgId: clientMsgIdSchema.optional(),
  })
  .refine((b) => b.attachmentId !== undefined || (b.text ?? '').trim().length > 0, {
    message: 'text or attachmentId is required',
    path: ['text'],
  });

export const editMessageBodySchema = z.object({ text });

/** Emoji reaction — a short unicode run, e.g. "👍", "❤️", "🔥". */
export const reactionBodySchema = z.object({
  emoji: z.string().trim().min(1).max(16),
});

export const searchMessagesQuerySchema = z.object({
  q: z.string().trim().min(2, 'Search needs at least 2 characters').max(200),
  before: id.optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const messageIdParamBodySchema = z.object({ messageId: bodyId });

export const markReadBodySchema = z.object({ messageId: bodyId.optional() }).default({});

export const blockBodySchema = z.object({ userId: bodyId });

// ---- Socket payloads ----

export const socketSendMessageSchema = z
  .object({
    conversationId: bodyId.optional(),
    toUserId: bodyId.optional(),
    text: text.optional(),
    attachmentId: bodyId.optional(),
    clientMsgId: clientMsgIdSchema.optional(),
  })
  .refine(
    (b) => {
      // attachmentId already pins the conversation — no toUserId allowed with it.
      if (b.attachmentId !== undefined) return b.toUserId === undefined;
      return (b.conversationId === undefined) !== (b.toUserId === undefined);
    },
    {
      message: 'Provide conversationId or toUserId; media sends use attachmentId only',
    },
  )
  .refine((b) => b.attachmentId !== undefined || (b.text ?? '').trim().length > 0, {
    message: 'text or attachmentId is required',
    path: ['text'],
  });

export const socketReceiptSchema = z.object({
  conversationId: bodyId,
  messageId: bodyId,
});

export const socketReadSchema = z.object({
  conversationId: bodyId,
  messageId: bodyId.optional(),
});

export const socketTypingSchema = z.object({ conversationId: bodyId });
