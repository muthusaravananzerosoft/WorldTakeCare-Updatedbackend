import type { Socket } from 'socket.io';
import type { ChatService } from '../../services/chat.service.js';
import type { RelationshipService } from '../../services/relationship.service.js';
import {
  socketReadSchema,
  socketReceiptSchema,
  socketSendMessageSchema,
  socketTypingSchema,
} from '../../validators/chat.validation.js';
import { CHAT_EVENTS } from '../events.js';
import { userRoom } from '../gateway.js';
import { bindEvent, type SocketSession } from '../socket-utils.js';

const CONVERSATION_CACHE_TTL_MS = 2 * 60 * 1000;

export function registerChatHandlers(
  socket: Socket,
  deps: { chat: ChatService; relationships: RelationshipService },
) {
  const { chat, relationships } = deps;

  /** Participant check with a short per-socket cache (typing fires often). */
  const otherUserFor = async (s: SocketSession, conversationId: number) => {
    const cached = s.conversationCache.get(conversationId);
    if (cached && cached.expiresAt > Date.now()) return cached.otherUserId;
    const otherUserId = await chat.otherParticipantId(conversationId, s.user.id);
    if (!(await relationships.canInteract(s.user.id, otherUserId))) return null;
    s.conversationCache.set(conversationId, {
      otherUserId,
      expiresAt: Date.now() + CONVERSATION_CACHE_TTL_MS,
    });
    return otherUserId;
  };

  bindEvent(
    socket,
    CHAT_EVENTS.SEND,
    { schema: socketSendMessageSchema, bucket: 'message' },
    async (data, { session: s }) => {
      const result = await chat.sendMessage(s.user.id, data);
      if (!result.duplicate) {
        socket
          .to(userRoom(result.recipientId))
          .emit(CHAT_EVENTS.MESSAGE_NEW, { message: result.message });
        // Sender's other devices (this socket gets the ack instead).
        socket.to(userRoom(s.user.id)).emit(CHAT_EVENTS.MESSAGE_NEW, { message: result.message });
      }
      return { clientMsgId: data.clientMsgId ?? null, message: result.message };
    },
  );

  bindEvent(
    socket,
    CHAT_EVENTS.DELIVERED,
    { schema: socketReceiptSchema, bucket: 'receipt' },
    async (data, { session: s }) => {
      const receipt = await chat.markDelivered(s.user.id, data.conversationId, data.messageId);
      socket.to(userRoom(receipt.otherUserId)).emit(CHAT_EVENTS.MESSAGE_DELIVERED, receipt);
      return receipt;
    },
  );

  bindEvent(
    socket,
    CHAT_EVENTS.READ,
    { schema: socketReadSchema, bucket: 'receipt' },
    async (data, { session: s }) => {
      const receipt = await chat.markRead(s.user.id, data.conversationId, data.messageId);
      if (receipt) {
        socket.to(userRoom(receipt.otherUserId)).emit(CHAT_EVENTS.MESSAGE_READ, receipt);
        // Sync unread badges on my other devices.
        socket.to(userRoom(s.user.id)).emit(CHAT_EVENTS.MESSAGE_READ, receipt);
      }
      return receipt;
    },
  );

  for (const event of [CHAT_EVENTS.TYPING_START, CHAT_EVENTS.TYPING_STOP]) {
    bindEvent(
      socket,
      event,
      { schema: socketTypingSchema, bucket: 'typing' },
      async (data, { session: s }) => {
        const otherUserId = await otherUserFor(s, data.conversationId);
        if (otherUserId === null) return { delivered: false };
        socket
          .to(userRoom(otherUserId))
          .emit(event, { conversationId: data.conversationId, userId: s.user.id });
        return { delivered: true };
      },
    );
  }
}
