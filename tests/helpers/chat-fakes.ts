import type {
  ChatAttachmentRecord,
  ChatMessage,
  ChatParty,
  ConversationParticipantRecord,
  MessageReaction,
} from '../../src/entities/chat.types.js';
import type { CallHistoryItem, CallLogRecord } from '../../src/entities/call.types.js';
import type { CallLogRepository } from '../../src/repositories/call-log.repository.js';
import type { ChatRepository, InsertMessageData } from '../../src/repositories/chat.repository.js';
import type { PresenceRepository } from '../../src/repositories/presence.repository.js';
import type { RelationshipRepository } from '../../src/repositories/relationship.repository.js';

/** In-memory stand-ins for the MySQL repositories (same contracts). */
export function createFakeStore(users: ChatParty[], connections: [number, number][]) {
  const people = new Map(users.map((u) => [u.id, u]));
  const connected = new Set(connections.map(([a, b]) => `${Math.min(a, b)}:${Math.max(a, b)}`));
  const blocks = new Set<string>();
  const conversations = new Map<string, number>();
  const participants: ConversationParticipantRecord[] = [];
  const messages: ChatMessage[] = [];
  const deletions = new Set<string>();
  const clearedBefore = new Map<string, number>();
  const attachments = new Map<number, ChatAttachmentRecord>();
  const reactions = new Map<string, MessageReaction>();
  const pins = new Map<string, { pinnedBy: number; pinnedAt: string }>();
  const callLogs = new Map<string, CallLogRecord>();
  const lastSeen = new Map<number, string>();
  let nextConv = 1;
  let nextMsg = 1;
  let nextAtt = 1;
  let nextCall = 1;

  const visible = (m: ChatMessage, userId: number) =>
    !deletions.has(`${m.id}:${userId}`) &&
    m.id > (clearedBefore.get(`${m.conversationId}:${userId}`) ?? 0);
  const part = (c: number, u: number) =>
    participants.find((p) => p.conversationId === c && p.userId === u);

  const chat: ChatRepository = {
    async getOrCreateDirect(a, b) {
      const key = `${Math.min(a, b)}:${Math.max(a, b)}`;
      let id = conversations.get(key);
      if (!id) {
        id = nextConv++;
        conversations.set(key, id);
        participants.push(
          { conversationId: id, userId: a, lastDeliveredMessageId: 0, lastReadMessageId: 0 },
          { conversationId: id, userId: b, lastDeliveredMessageId: 0, lastReadMessageId: 0 },
        );
      }
      return id;
    },
    async findParticipants(c) {
      return participants.filter((p) => p.conversationId === c).map((p) => ({ ...p }));
    },
    async listConversations(userId, { limit, offset }) {
      const mine = participants.filter((p) => p.userId === userId);
      const rows = mine
        .map((p) => {
          const other = participants.find(
            (o) => o.conversationId === p.conversationId && o.userId !== userId,
          )!;
          const msgs = messages.filter(
            (m) => m.conversationId === p.conversationId && visible(m, userId),
          );
          const last = msgs[msgs.length - 1];
          return {
            conversationId: p.conversationId,
            lastMessageAt: last?.createdAt ?? null,
            myLastReadMessageId: p.lastReadMessageId,
            otherUser: people.get(other.userId)!,
            otherLastReadMessageId: other.lastReadMessageId,
            otherLastDeliveredMessageId: other.lastDeliveredMessageId,
            lastVisibleMessageId: last?.id ?? null,
            unreadCount: msgs.filter((m) => m.id > p.lastReadMessageId && m.senderId !== userId)
              .length,
          };
        })
        .filter((r) => r.lastVisibleMessageId !== null);
      return { rows: rows.slice(offset, offset + limit), total: rows.length };
    },
    async findMessagesByIds(ids) {
      return messages.filter((m) => ids.includes(m.id));
    },
    async findMessagesBefore(c, u, before, limit) {
      return messages
        .filter((m) => m.conversationId === c && m.id < (before ?? Infinity) && visible(m, u))
        .sort((a, b) => b.id - a.id)
        .slice(0, limit);
    },
    async findMessagesAfter(c, u, after, limit) {
      return messages
        .filter((m) => m.conversationId === c && m.id > after && visible(m, u))
        .slice(0, limit);
    },
    async findMessageById(id) {
      return messages.find((m) => m.id === id) ?? null;
    },
    async findByClientMsgId(s, cid) {
      return messages.find((m) => m.senderId === s && m.clientMsgId === cid) ?? null;
    },
    async insertMessage(data: InsertMessageData) {
      const m: ChatMessage = {
        id: nextMsg++,
        conversationId: data.conversationId,
        senderId: data.senderId,
        kind: data.kind,
        body: data.body,
        meta: data.meta ?? null,
        clientMsgId: data.clientMsgId ?? null,
        createdAt: new Date().toISOString(),
        editedAt: null,
        deletedForAll: false,
        reactions: [],
      };
      messages.push(m);
      const p = part(data.conversationId, data.senderId);
      if (p) p.lastReadMessageId = p.lastDeliveredMessageId = m.id;
      return m;
    },
    async markDelivered(c, u, id) {
      const p = part(c, u)!;
      p.lastDeliveredMessageId = Math.max(p.lastDeliveredMessageId, id);
    },
    async markRead(c, u, id) {
      const p = part(c, u)!;
      p.lastReadMessageId = Math.max(p.lastReadMessageId, id);
      p.lastDeliveredMessageId = Math.max(p.lastDeliveredMessageId, id);
    },
    async latestMessageId(c) {
      const ids = messages.filter((m) => m.conversationId === c).map((m) => m.id);
      return ids.length ? Math.max(...ids) : null;
    },
    async deleteForUser(id, u) {
      deletions.add(`${id}:${u}`);
    },
    async clearConversation(c, u) {
      const latest = Math.max(
        0,
        ...messages.filter((m) => m.conversationId === c).map((m) => m.id),
      );
      clearedBefore.set(`${c}:${u}`, latest);
      const p = part(c, u);
      if (p) {
        p.lastReadMessageId = Math.max(p.lastReadMessageId, latest);
        p.lastDeliveredMessageId = Math.max(p.lastDeliveredMessageId, latest);
      }
    },
    async unreadTotal(u) {
      return participants
        .filter((p) => p.userId === u)
        .reduce(
          (sum, p) =>
            sum +
            messages.filter(
              (m) =>
                m.conversationId === p.conversationId &&
                m.id > p.lastReadMessageId &&
                m.senderId !== u &&
                !m.deletedForAll &&
                visible(m, u),
            ).length,
          0,
        );
    },

    async insertAttachment(data) {
      const att: ChatAttachmentRecord = {
        id: nextAtt++,
        conversationId: data.conversationId,
        uploaderId: data.uploaderId,
        messageId: null,
        kind: data.kind,
        fileName: data.fileName,
        mimeType: data.mimeType,
        sizeBytes: data.sizeBytes,
        storageKey: data.storageKey,
        createdAt: new Date().toISOString(),
      };
      attachments.set(att.id, att);
      return { ...att };
    },
    async findAttachmentById(id) {
      const att = attachments.get(id);
      return att ? { ...att } : null;
    },
    async attachToMessage(attachmentId, messageId) {
      const att = attachments.get(attachmentId);
      if (att) att.messageId = messageId;
    },
    async attachmentForMessage(messageId) {
      return [...attachments.values()].find((a) => a.messageId === messageId) ?? null;
    },
    async updateMessageText(messageId, body) {
      const m = messages.find((x) => x.id === messageId);
      if (m) {
        m.body = body;
        m.editedAt = new Date().toISOString();
      }
    },
    async markDeletedForAll(messageId) {
      const m = messages.find((x) => x.id === messageId);
      if (m) {
        m.deletedForAll = true;
        m.body = '';
        m.meta = null;
      }
    },
    async upsertReaction(messageId, userId, emoji) {
      reactions.set(`${messageId}:${userId}`, { userId, emoji });
    },
    async deleteReaction(messageId, userId) {
      reactions.delete(`${messageId}:${userId}`);
    },
    async reactionsForMessages(ids) {
      const map = new Map<number, MessageReaction[]>();
      for (const [key, r] of reactions) {
        const msgId = Number(key.split(':')[0]);
        if (ids.includes(msgId)) map.set(msgId, [...(map.get(msgId) ?? []), r]);
      }
      return map;
    },
    async pinMessage(conversationId, messageId, userId) {
      pins.set(`${conversationId}:${messageId}`, {
        pinnedBy: userId,
        pinnedAt: new Date().toISOString(),
      });
    },
    async unpinMessage(conversationId, messageId) {
      pins.delete(`${conversationId}:${messageId}`);
    },
    async pinnedMessageIds(conversationId) {
      return new Set(
        [...pins.keys()]
          .filter((k) => k.startsWith(`${conversationId}:`))
          .map((k) => Number(k.split(':')[1])),
      );
    },
    async listPinnedMessages(conversationId, userId) {
      return [...pins.entries()]
        .filter(([k]) => k.startsWith(`${conversationId}:`))
        .map(([k, p]) => ({
          message: messages.find(
            (m) => m.id === Number(k.split(':')[1]) && visible(m, userId),
          )!,
          pinnedBy: p.pinnedBy,
          pinnedAt: p.pinnedAt,
        }))
        .filter((p) => p.message);
    },
    async searchMessages(conversationId, userId, q, before, limit) {
      const needle = q.replace(/\\(.)/g, '$1').toLowerCase();
      return messages
        .filter(
          (m) =>
            m.conversationId === conversationId &&
            m.id < (before ?? Infinity) &&
            !m.deletedForAll &&
            visible(m, userId) &&
            m.body.toLowerCase().includes(needle),
        )
        .sort((a, b) => b.id - a.id)
        .slice(0, limit);
    },
  };

  const relationships: RelationshipRepository = {
    async areConnected(a, b) {
      return connected.has(`${Math.min(a, b)}:${Math.max(a, b)}`);
    },
    async connectedUserIds(u) {
      return [...connected].flatMap((k) => {
        const [a, b] = k.split(':').map(Number) as [number, number];
        return a === u ? [b] : b === u ? [a] : [];
      });
    },
    async isBlockedEitherWay(a, b) {
      return blocks.has(`${a}>${b}`) || blocks.has(`${b}>${a}`);
    },
    async block(a, b) {
      blocks.add(`${a}>${b}`);
    },
    async unblock(a, b) {
      blocks.delete(`${a}>${b}`);
    },
    async listBlocked(a) {
      return [...blocks]
        .filter((k) => k.startsWith(`${a}>`))
        .map((k) => ({
          ...people.get(Number(k.split('>')[1]))!,
          blockedAt: new Date().toISOString(),
        }));
    },
    async findActiveParty(id) {
      return people.get(id) ?? null;
    },
  };

  const calls: CallLogRepository = {
    async create(d) {
      callLogs.set(d.callId, {
        id: nextCall++,
        callId: d.callId,
        conversationId: d.conversationId,
        callerId: d.callerId,
        calleeId: d.calleeId,
        type: d.type,
        status: d.status,
        endReason: null,
        createdAt: new Date().toISOString(),
        answeredAt: null,
        endedAt: null,
        durationSec: 0,
      });
    },
    async markAnswered(id) {
      const c = callLogs.get(id);
      if (c && c.status === 'ringing')
        Object.assign(c, { status: 'ongoing', answeredAt: new Date().toISOString() });
    },
    async finish(id, d) {
      const c = callLogs.get(id);
      if (c && (c.status === 'ringing' || c.status === 'ongoing' || c.status === d.status)) {
        Object.assign(c, {
          status: d.status,
          endReason: d.endReason,
          durationSec: d.durationSec,
          endedAt: new Date().toISOString(),
        });
      }
    },
    async findByCallId(id) {
      return callLogs.get(id) ?? null;
    },
    async historyForUser(u, before, limit) {
      return [...callLogs.values()]
        .filter((c) => (c.callerId === u || c.calleeId === u) && c.id < (before ?? Infinity))
        .sort((a, b) => b.id - a.id)
        .slice(0, limit)
        .map((c): CallHistoryItem => ({
          ...c,
          direction: c.callerId === u ? 'outgoing' : 'incoming',
          otherUser: people.get(c.callerId === u ? c.calleeId : c.callerId)!,
        }));
    },
  };

  const presence: PresenceRepository = {
    async touchLastSeen(u) {
      const now = new Date().toISOString();
      lastSeen.set(u, now);
      return now;
    },
    async findLastSeen(ids) {
      return new Map(ids.filter((i) => lastSeen.has(i)).map((i) => [i, lastSeen.get(i)!]));
    },
  };

  return {
    chat,
    relationships,
    calls,
    presence,
    state: { messages, callLogs, blocks, participants, attachments, reactions, pins },
  };
}
