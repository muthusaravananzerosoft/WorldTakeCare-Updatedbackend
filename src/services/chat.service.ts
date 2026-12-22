import { randomUUID } from 'node:crypto';
import { AppError } from '../common/errors/app-error.js';
import { env } from '../config/env.config.js';
import type {
  ChatAttachmentRecord,
  ChatMessage,
  ConversationSummary,
  MessagePage,
  MessageStatus,
  ReceiptUpdate,
  SendMessageInput,
  SendMessageResult,
} from '../entities/chat.types.js';
import type { CallEndStatus, CallType } from '../entities/call.types.js';
import type { CreateNotificationInput } from '../entities/notification.types.js';
import type { ChatMediaStorage } from '../integrations/storage/chat-media.storage.js';
import { chatMediaStorage } from '../integrations/storage/chat-media.storage.js';
import { chatRepository, type ChatRepository } from '../repositories/chat.repository.js';
import { notificationService, partyLabel } from './notification.service.js';
import { relationshipService, type RelationshipService } from './relationship.service.js';

export interface ChatServiceDeps {
  chat: ChatRepository;
  relationships: RelationshipService;
  media?: ChatMediaStorage;
  maxMessageLength?: number;
  onNotice?: (input: CreateNotificationInput) => Promise<unknown>;
  onConversationRead?: (userId: number, conversationId: number) => Promise<unknown>;
}

export const MEDIA_MESSAGE_MIME_TYPES: Record<string, 'image' | 'video' | 'file'> = {
  'image/jpeg': 'image',
  'image/png': 'image',
  'image/gif': 'image',
  'image/webp': 'image',
  'video/mp4': 'video',
  'video/webm': 'video',
  'video/quicktime': 'video',
  'application/pdf': 'file',
  'text/plain': 'file',
  'text/csv': 'file',
  'application/msword': 'file',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'file',
  'application/vnd.ms-excel': 'file',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'file',
  'application/vnd.ms-powerpoint': 'file',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'file',
  'application/zip': 'file',
};

/** Keep only a safe display name — never the client's raw path characters. */
function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? 'file';
  return base.replace(/[^\w.\-() ]+/g, '_').slice(0, 120) || 'file';
}

/** Attachment payload embedded in message meta — the URL is the protected route. */
function toAttachmentPayload(record: ChatAttachmentRecord) {
  return {
    id: record.id,
    kind: record.kind,
    url: `/api/v1/chat/attachments/${record.id}`,
    fileName: record.fileName,
    mimeType: record.mimeType,
    sizeBytes: record.sizeBytes,
  };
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

function messagePreview(message: ChatMessage): string {
  if (message.kind === 'image') return 'Sent a photo';
  if (message.kind === 'video') return 'Sent a video';
  if (message.kind === 'file') return 'Sent a file';
  const text = message.body.trim();
  if (!text) return 'New message';
  return text.length > 120 ? `${text.slice(0, 117)}...` : text;
}

export function createChatService(deps: ChatServiceDeps) {
  const { chat, relationships } = deps;
  const media = deps.media ?? chatMediaStorage;
  const maxLength = deps.maxMessageLength ?? env.CHAT_MESSAGE_MAX_LENGTH;
  const onNotice = deps.onNotice;
  const onConversationRead = deps.onConversationRead;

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
      const [messages, canMessage, reactionMap] = await Promise.all([
        chat.findMessagesByIds(lastIds),
        Promise.all(rows.map((r) => relationships.canInteract(userId, r.otherUser.id))),
        chat.reactionsForMessages(lastIds),
      ]);
      const byId = new Map(
        messages.map((m) => [m.id, { ...m, reactions: reactionMap.get(m.id) ?? [] }]),
      );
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
      const attachReactions = async (rows: ChatMessage[]) => {
        const map = await chat.reactionsForMessages(rows.map((m) => m.id));
        return rows.map((m) => withStatus({ ...m, reactions: map.get(m.id) ?? [] }, userId, other));
      };
      if (options.after !== undefined) {
        const rows = await chat.findMessagesAfter(
          conversationId,
          userId,
          options.after,
          options.limit,
        );
        return { messages: await attachReactions(rows), nextCursor: null };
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
      const messages = await attachReactions(page.reverse());
      return { messages, nextCursor: hasMore ? (messages[0]?.id ?? null) : null };
    },

    /** Multipart upload → chat_attachments row; the file lands in the private store. */
    async uploadAttachment(
      userId: number,
      conversationId: number,
      file: { buffer: Buffer; mimetype: string; originalname: string; size: number },
    ) {
      const { other } = await requireMembership(conversationId, userId);
      await relationships.assertCanInteract(userId, other.userId);
      const kind = MEDIA_MESSAGE_MIME_TYPES[file.mimetype];
      if (!kind) throw AppError.badRequest(`Unsupported file type: ${file.mimetype}`);
      const fileName = safeFileName(file.originalname);
      const storageKey = `${conversationId}/${randomUUID()}-${fileName}`;
      await media.put(storageKey, file.buffer);
      const attachment = await chat.insertAttachment({
        conversationId,
        uploaderId: userId,
        kind,
        fileName,
        mimeType: file.mimetype,
        sizeBytes: file.size,
        storageKey,
      });
      return { attachment: toAttachmentPayload(attachment) };
    },

    /** Streams an attachment to a conversation participant (download route). */
    async openAttachment(userId: number, attachmentId: number) {
      const attachment = await chat.findAttachmentById(attachmentId);
      if (!attachment) throw AppError.notFound('Attachment not found');
      await requireMembership(attachment.conversationId, userId);
      // Block access when the carrying message was deleted for everyone.
      if (attachment.messageId !== null) {
        const msg = await chat.findMessageById(attachment.messageId);
        if (msg?.deletedForAll) throw AppError.notFound('Attachment not found');
      }
      if (!(await media.exists(attachment.storageKey)))
        throw AppError.notFound('Attachment not found');
      return { attachment, path: media.resolve(attachment.storageKey) };
    },

    async sendMessage(userId: number, input: SendMessageInput): Promise<SendMessageResult> {
      let kind: ChatMessage['kind'] = 'text';
      let meta: Record<string, unknown> | null = null;
      const text = sanitizeMessageText(input.text ?? '');

      // Media message: the attachment defines conversation + kind; text is an optional caption.
      let attachment: ChatAttachmentRecord | null = null;
      if (input.attachmentId !== undefined) {
        attachment = await chat.findAttachmentById(input.attachmentId);
        if (!attachment || attachment.uploaderId !== userId)
          throw AppError.notFound('Attachment not found');
        if (attachment.messageId !== null)
          throw AppError.badRequest('Attachment is already used by another message');
        if (input.conversationId !== undefined && input.conversationId !== attachment.conversationId)
          throw AppError.badRequest('Attachment belongs to a different conversation');
        if (input.toUserId !== undefined)
          throw AppError.badRequest('Media messages must target the attachment conversation');
        kind = attachment.kind;
        meta = { attachment: toAttachmentPayload(attachment) };
      } else {
        if (!text) throw AppError.badRequest('Message cannot be empty');
      }
      if (text.length > maxLength) {
        throw AppError.badRequest(`Message is too long (max ${maxLength} characters)`);
      }

      let conversationId: number;
      let recipientId: number;
      if (attachment) {
        conversationId = attachment.conversationId;
        recipientId = (await requireMembership(conversationId, userId)).other.userId;
        await relationships.assertCanInteract(userId, recipientId);
      } else if (input.conversationId !== undefined) {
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
        kind,
        body: text,
        meta,
        clientMsgId: input.clientMsgId ?? null,
      });
      if (attachment) await chat.attachToMessage(attachment.id, message.id);
      const sent = { ...message, status: 'sent' as const };
      const actor = await relationships.findActiveParty(userId);
      void onNotice?.({
        userId: recipientId,
        actorId: userId,
        kind: 'message',
        title: `New message from ${partyLabel(actor)}`,
        body: messagePreview(sent),
        href: `/messages/?userId=${userId}`,
        entityType: 'conversation',
        entityId: conversationId,
      })?.catch(() => {
        // Bell write is best effort.
      });
      return { message: sent, recipientId, duplicate: false };
    },

    /** Edit own text message — media/call/system kinds are immutable. */
    async editMessage(userId: number, messageId: number, rawText: string) {
      const message = await chat.findMessageById(messageId);
      if (!message) throw AppError.notFound('Message not found');
      if (message.senderId !== userId) throw AppError.forbidden('You can only edit your own messages');
      if (message.deletedForAll) throw AppError.notFound('Message not found');
      if (message.kind !== 'text') throw AppError.badRequest('Only text messages can be edited');
      const text = sanitizeMessageText(rawText);
      if (!text) throw AppError.badRequest('Message cannot be empty');
      if (text.length > maxLength)
        throw AppError.badRequest(`Message is too long (max ${maxLength} characters)`);
      const { other } = await requireMembership(message.conversationId, userId);
      await chat.updateMessageText(messageId, text);
      const updated = (await chat.findMessageById(messageId))!;
      updated.reactions = (await chat.reactionsForMessages([messageId])).get(messageId) ?? [];
      return { message: withStatus(updated, userId, other), otherUserId: other.userId };
    },

    /** Sender-only tombstone: content masked for everyone, message stays in order. */
    async deleteForEveryone(userId: number, messageId: number) {
      const message = await chat.findMessageById(messageId);
      if (!message || message.deletedForAll) throw AppError.notFound('Message not found');
      if (message.senderId !== userId)
        throw AppError.forbidden('You can only delete your own messages');
      const { other } = await requireMembership(message.conversationId, userId);
      await chat.markDeletedForAll(messageId);
      // Tombstoned media: also drop the underlying file (meta is masked but storage would linger).
      const att = await chat.attachmentForMessage(messageId);
      if (att) await media.delete(att.storageKey);
      return {
        messageId,
        conversationId: message.conversationId,
        otherUserId: other.userId,
        deleted: true,
      };
    },

    async setReaction(userId: number, messageId: number, emoji: string) {
      const message = await chat.findMessageById(messageId);
      if (!message || message.deletedForAll) throw AppError.notFound('Message not found');
      const { other } = await requireMembership(message.conversationId, userId);
      await chat.upsertReaction(messageId, userId, emoji);
      return {
        messageId,
        conversationId: message.conversationId,
        userId,
        emoji,
        otherUserId: other.userId,
      };
    },

    async removeReaction(userId: number, messageId: number) {
      const message = await chat.findMessageById(messageId);
      if (!message) throw AppError.notFound('Message not found');
      const { other } = await requireMembership(message.conversationId, userId);
      await chat.deleteReaction(messageId, userId);
      return {
        messageId,
        conversationId: message.conversationId,
        userId,
        emoji: null,
        otherUserId: other.userId,
      };
    },

    async pinMessage(userId: number, conversationId: number, messageId: number) {
      const { other } = await requireMembership(conversationId, userId);
      const message = await chat.findMessageById(messageId);
      if (!message || message.conversationId !== conversationId || message.deletedForAll)
        throw AppError.notFound('Message not found');
      await chat.pinMessage(conversationId, messageId, userId);
      return { conversationId, messageId, pinnedBy: userId, otherUserId: other.userId };
    },

    async unpinMessage(userId: number, conversationId: number, messageId: number) {
      const { other } = await requireMembership(conversationId, userId);
      const message = await chat.findMessageById(messageId);
      if (!message || message.conversationId !== conversationId)
        throw AppError.notFound('Message not found');
      await chat.unpinMessage(conversationId, messageId);
      return { conversationId, messageId, otherUserId: other.userId };
    },

    async listPins(userId: number, conversationId: number) {
      await requireMembership(conversationId, userId);
      const pinned = await chat.listPinnedMessages(conversationId, userId);
      const ids = pinned.map((p) => p.message.id);
      const reactionMap = await chat.reactionsForMessages(ids);
      return {
        pins: pinned.map((p) => ({
          message: { ...p.message, reactions: reactionMap.get(p.message.id) ?? [] },
          pinnedBy: p.pinnedBy,
          pinnedAt: p.pinnedAt,
        })),
      };
    },

    async searchMessages(
      userId: number,
      conversationId: number,
      q: string,
      options: { before?: number | undefined; limit: number },
    ): Promise<MessagePage> {
      const { other } = await requireMembership(conversationId, userId);
      const needle = sanitizeMessageText(q);
      if (needle.length < 2) throw AppError.badRequest('Search needs at least 2 characters');
      // Escape LIKE wildcards so % and _ in the query are literal.
      const escaped = needle.replace(/[\\%_]/g, (ch) => `\\${ch}`);
      const rows = await chat.searchMessages(
        conversationId,
        userId,
        escaped,
        options.before ?? null,
        options.limit + 1,
      );
      const hasMore = rows.length > options.limit;
      const page = rows.slice(0, options.limit);
      const reactionMap = await chat.reactionsForMessages(page.map((m) => m.id));
      const messages = page
        .reverse()
        .map((m) =>
          withStatus({ ...m, reactions: reactionMap.get(m.id) ?? [] }, userId, other),
        );
      return { messages, nextCursor: hasMore ? (messages[0]?.id ?? null) : null };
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
      void onConversationRead?.(userId, conversationId)?.catch(() => {
        // Bell read-sync is best effort.
      });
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

    /**
     * Clear chat "for me": hides the conversation row and all current messages
     * for the requester only. The other participant keeps the history, and the
     * thread reappears in the inbox if they send a new message.
     */
    async deleteConversation(userId: number, conversationId: number) {
      await requireMembership(conversationId, userId);
      await chat.clearConversation(conversationId, userId);
      return { conversationId, deleted: true };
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
  onNotice: (input) => notificationService.createAndPush(input),
  onConversationRead: (userId, conversationId) =>
    notificationService.markEntityRead(userId, 'conversation', conversationId),
});
