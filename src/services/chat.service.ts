import { AppError } from '../common/errors/app-error.js';
import { env } from '../config/env.config.js';
import type {
  ChatMessage,
  ConversationSummary,
  MessagePage,
  MessageStatus,
  ReceiptUpdate,
  SendMessageInput,
  SendMessageResult,
} from '../entities/chat.types.js';
import type { CallEndStatus, CallType } from '../entities/call.types.js';
import { chatRepository, type ChatRepository } from '../repositories/chat.repository.js';
import { relationshipService, type RelationshipService } from './relationship.service.js';

export interface ChatServiceDeps {
  chat: ChatRepository;
  relationships: RelationshipService;
  maxMessageLength?: number;
}

// C0 controls except \t \n, DEL, C1 controls, and bidi override characters
// (used to spoof text direction). Everything else — emoji, any script — is kept.
/* eslint-disable no-control-regex -- intentionally matching control characters */
const UNSAFE_CHARS =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g;
/* eslint-enable no-control-regex */

/**
 * Normalises message text for storage. Text is stored and returned as plain
 * text — clients must render it as text (React does by default), never as HTML.
 */
export function sanitizeMessageText(input: string): string {
  return input
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(UNSAFE_CHARS, '')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim();
}

export function callMessageBody(
  type: CallType,
  status: CallEndStatus,
  durationSec: number,
): string {
  const label = type === 'video' ? 'video call' : 'audio call';
  switch (status) {
    case 'completed': {
      const m = Math.floor(durationSec / 60);
      const s = String(durationSec % 60).padStart(2, '0');
      return `${type === 'video' ? 'Video' : 'Audio'} call (${m}:${s})`;
    }
    case 'rejected':
      return `Declined ${label}`;
    case 'failed':
      return `Failed ${label}`;
    default:
      // missed, cancelled, busy → the callee missed it.
      return `Missed ${label}`;
  }
}

export function createChatService(deps: ChatServiceDeps) {
  const { chat, relationships } = deps;
  const maxLength = deps.maxMessageLength ?? env.CHAT_MESSAGE_MAX_LENGTH;

  /** 404 unless `userId` is in the conversation (never leak that it exists). */
  const requireMembership = async (conversationId: number, userId: number) => {
    const participants = await chat.findParticipants(conversationId);
    const me = participants.find((p) => p.userId === userId);
    const other = participants.find((p) => p.userId !== userId);
    if (!me || !other) throw AppError.notFound('Conversation not found');
    return { me, other };
  };

  const withStatus = (
    message: ChatMessage,
    viewerId: number,
    other: { lastDeliveredMessageId: number; lastReadMessageId: number },
  ): ChatMessage => {
    if (message.senderId !== viewerId) return message;
    let status: MessageStatus = 'sent';
    if (other.lastReadMessageId >= message.id) status = 'read';
    else if (other.lastDeliveredMessageId >= message.id) status = 'delivered';
    return { ...message, status };
  };

  const service = {
    requireMembership,

    /** Other participant's id when `userId` belongs to the conversation (socket typing checks). */
    async otherParticipantId(conversationId: number, userId: number): Promise<number> {
      return (await requireMembership(conversationId, userId)).other.userId;
    },

    async openDirect(userId: number, otherUserId: number) {
      const otherUser = await relationships.assertCanInteract(userId, otherUserId);
      const conversationId = await chat.getOrCreateDirect(userId, otherUserId);
      return { id: conversationId, type: 'direct' as const, otherUser, canMessage: true };
    },

    async listConversations(userId: number, page: number, limit: number) {
      const { rows, total } = await chat.listConversations(userId, {
        limit,
        offset: (page - 1) * limit,
      });
      const lastIds = rows
        .map((r) => r.lastVisibleMessageId)
        .filter((id): id is number => id !== null);
      const [messages, canMessage] = await Promise.all([
        chat.findMessagesByIds(lastIds),
        Promise.all(rows.map((r) => relationships.canInteract(userId, r.otherUser.id))),
      ]);
      const byId = new Map(messages.map((m) => [m.id, m]));
      const conversations: ConversationSummary[] = rows.map((r, i) => {
        const last = r.lastVisibleMessageId === null ? undefined : byId.get(r.lastVisibleMessageId);
        const other = {
          lastDeliveredMessageId: r.otherLastDeliveredMessageId,
          lastReadMessageId: r.otherLastReadMessageId,
        };
        return {
          id: r.conversationId,
          type: 'direct',
          otherUser: r.otherUser,
          lastMessage: last ? withStatus(last, userId, other) : null,
          unreadCount: r.unreadCount,
          lastMessageAt: r.lastMessageAt,
          otherLastReadMessageId: r.otherLastReadMessageId,
          otherLastDeliveredMessageId: r.otherLastDeliveredMessageId,
          canMessage: canMessage[i] ?? false,
        };
      });
      return { conversations, page, limit, total, totalPages: Math.ceil(total / limit) };
    },

    async getMessages(
      userId: number,
      conversationId: number,
      options: { before?: number | undefined; after?: number | undefined; limit: number },
    ): Promise<MessagePage> {
      const { other } = await requireMembership(conversationId, userId);
      if (options.after !== undefined) {
        const rows = await chat.findMessagesAfter(
          conversationId,
          userId,
          options.after,
          options.limit,
        );
        return { messages: rows.map((m) => withStatus(m, userId, other)), nextCursor: null };
      }
      const rows = await chat.findMessagesBefore(
        conversationId,
        userId,
        options.before ?? null,
        options.limit + 1,
      );
      const hasMore = rows.length > options.limit;
      const page = rows.slice(0, options.limit);
      // Oldest → newest so clients can append directly.
      const messages = page.reverse().map((m) => withStatus(m, userId, other));
      return { messages, nextCursor: hasMore ? (messages[0]?.id ?? null) : null };
    },

    async sendMessage(userId: number, input: SendMessageInput): Promise<SendMessageResult> {
      const text = sanitizeMessageText(input.text);
      if (!text) throw AppError.badRequest('Message cannot be empty');
      if (text.length > maxLength) {
        throw AppError.badRequest(`Message is too long (max ${maxLength} characters)`);
      }

      let conversationId: number;
      let recipientId: number;
      if (input.conversationId !== undefined) {
        conversationId = input.conversationId;
        recipientId = (await requireMembership(conversationId, userId)).other.userId;
        await relationships.assertCanInteract(userId, recipientId);
      } else if (input.toUserId !== undefined) {
        recipientId = input.toUserId;
        conversationId = (await service.openDirect(userId, recipientId)).id;
      } else {
        throw AppError.badRequest('conversationId or toUserId is required');
      }

      // Idempotent retries: same clientMsgId from the same sender → same message.
      if (input.clientMsgId) {
        const existing = await chat.findByClientMsgId(userId, input.clientMsgId);
        if (existing)
          return { message: { ...existing, status: 'sent' }, recipientId, duplicate: true };
      }

      const message = await chat.insertMessage({
        conversationId,
        senderId: userId,
        kind: 'text',
        body: text,
        clientMsgId: input.clientMsgId ?? null,
      });
      return { message: { ...message, status: 'sent' }, recipientId, duplicate: false };
    },

    /** Call summary bubble (missed / declined / duration) written by the call service. */
    async postCallMessage(data: {
      conversationId: number;
      callerId: number;
      callId: string;
      type: CallType;
      status: CallEndStatus;
      durationSec: number;
    }): Promise<ChatMessage> {
      return chat.insertMessage({
        conversationId: data.conversationId,
        senderId: data.callerId,
        kind: 'call',
        body: callMessageBody(data.type, data.status, data.durationSec),
        meta: {
          callId: data.callId,
          callType: data.type,
          callStatus: data.status,
          durationSec: data.durationSec,
        },
      });
    },

    async markDelivered(
      userId: number,
      conversationId: number,
      messageId: number,
    ): Promise<ReceiptUpdate> {
      const { other } = await requireMembership(conversationId, userId);
      const message = await chat.findMessageById(messageId);
      if (!message || message.conversationId !== conversationId)
        throw AppError.notFound('Message not found');
      await chat.markDelivered(conversationId, userId, messageId);
      return {
        conversationId,
        userId,
        otherUserId: other.userId,
        messageId,
        at: new Date().toISOString(),
      };
    },

    /** Marks everything up to `messageId` (default: latest) as read. */
    async markRead(
      userId: number,
      conversationId: number,
      messageId?: number,
    ): Promise<ReceiptUpdate | null> {
      const { other } = await requireMembership(conversationId, userId);
      let upTo = messageId;
      if (upTo === undefined) {
        const latest = await chat.latestMessageId(conversationId);
        if (latest === null) return null;
        upTo = latest;
      } else {
        const message = await chat.findMessageById(upTo);
        if (!message || message.conversationId !== conversationId)
          throw AppError.notFound('Message not found');
      }
      await chat.markRead(conversationId, userId, upTo);
      return {
        conversationId,
        userId,
        otherUserId: other.userId,
        messageId: upTo,
        at: new Date().toISOString(),
      };
    },

    async deleteForMe(userId: number, messageId: number) {
      const message = await chat.findMessageById(messageId);
      if (!message) throw AppError.notFound('Message not found');
      await requireMembership(message.conversationId, userId);
      await chat.deleteForUser(messageId, userId);
      return { messageId, conversationId: message.conversationId, deleted: true };
    },

    async unreadTotal(userId: number) {
      return { unreadTotal: await chat.unreadTotal(userId) };
    },
  };
  return service;
}

export type ChatService = ReturnType<typeof createChatService>;

export const chatService = createChatService({
  chat: chatRepository,
  relationships: relationshipService,
});
