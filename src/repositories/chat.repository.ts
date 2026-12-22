import { databaseClient } from '../database/client.js';
import type {
  ChatAttachmentRecord,
  ChatMessage,
  ChatParty,
  ConversationParticipantRecord,
  MediaMessageKind,
  MessageKind,
  MessageReaction,
} from '../entities/chat.types.js';

export interface InsertMessageData {
  conversationId: number;
  senderId: number;
  kind: MessageKind;
  body: string;
  meta?: Record<string, unknown> | null;
  clientMsgId?: string | null;
}

/** Raw conversation row for "my conversations" — the service adds the last message + flags. */
export interface ConversationListRow {
  conversationId: number;
  lastMessageAt: string | null;
  myLastReadMessageId: number;
  otherUser: ChatParty;
  otherLastReadMessageId: number;
  otherLastDeliveredMessageId: number;
  lastVisibleMessageId: number | null;
  unreadCount: number;
}

export interface ChatRepository {
  /** Finds or creates the 1:1 conversation for the pair (race-safe via the unique direct_key). */
  getOrCreateDirect(userA: number, userB: number): Promise<number>;
  findParticipants(conversationId: number): Promise<ConversationParticipantRecord[]>;
  listConversations(
    userId: number,
    options: { limit: number; offset: number },
  ): Promise<{ rows: ConversationListRow[]; total: number }>;
  findMessagesByIds(ids: number[]): Promise<ChatMessage[]>;
  /** Visible messages for `userId`, newest first, `msg_id < before` (cursor). */
  findMessagesBefore(
    conversationId: number,
    userId: number,
    before: number | null,
    limit: number,
  ): Promise<ChatMessage[]>;
  /** Visible messages after `after`, oldest first (reconnect catch-up). */
  findMessagesAfter(
    conversationId: number,
    userId: number,
    after: number,
    limit: number,
  ): Promise<ChatMessage[]>;
  findMessageById(id: number): Promise<ChatMessage | null>;
  findByClientMsgId(senderId: number, clientMsgId: string): Promise<ChatMessage | null>;
  /** Inserts and bumps the conversation's last message pointer. */
  insertMessage(data: InsertMessageData): Promise<ChatMessage>;
  /** Monotonic update (GREATEST) — never moves a pointer backwards. */
  markDelivered(conversationId: number, userId: number, messageId: number): Promise<void>;
  /** Also advances delivered (read implies delivered). */
  markRead(conversationId: number, userId: number, messageId: number): Promise<void>;
  latestMessageId(conversationId: number): Promise<number | null>;
  deleteForUser(messageId: number, userId: number): Promise<void>;
  /**
   * Clear chat "for me": hides every current message for `userId` by moving
   * their cleared-before pointer (and read/delivered receipts) to the latest
   * message. Messages sent afterwards become visible again.
   */
  clearConversation(conversationId: number, userId: number): Promise<void>;
  unreadTotal(userId: number): Promise<number>;

  // ---- attachments ----
  insertAttachment(data: {
    conversationId: number;
    uploaderId: number;
    kind: MediaMessageKind;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    storageKey: string;
  }): Promise<ChatAttachmentRecord>;
  findAttachmentById(id: number): Promise<ChatAttachmentRecord | null>;
  /** Links an uploaded attachment to the message that carries it. */
  attachToMessage(attachmentId: number, messageId: number): Promise<void>;
  attachmentForMessage(messageId: number): Promise<ChatAttachmentRecord | null>;

  // ---- edit / delete-for-everyone ----
  updateMessageText(messageId: number, body: string): Promise<void>;
  markDeletedForAll(messageId: number): Promise<void>;

  // ---- reactions ----
  upsertReaction(messageId: number, userId: number, emoji: string): Promise<void>;
  deleteReaction(messageId: number, userId: number): Promise<void>;
  reactionsForMessages(ids: number[]): Promise<Map<number, MessageReaction[]>>;

  // ---- pins ----
  pinMessage(conversationId: number, messageId: number, userId: number): Promise<void>;
  unpinMessage(conversationId: number, messageId: number): Promise<void>;
  pinnedMessageIds(conversationId: number): Promise<Set<number>>;
  listPinnedMessages(
    conversationId: number,
    userId: number,
  ): Promise<{ message: ChatMessage; pinnedBy: number; pinnedAt: string }[]>;

  // ---- search ----
  searchMessages(
    conversationId: number,
    userId: number,
    q: string,
    before: number | null,
    limit: number,
  ): Promise<ChatMessage[]>;
}

interface MessageRow {
  msg_id: number | string;
  conv_id: number | string;
  sender_id: number | string;
  kind: MessageKind;
  body: string;
  meta: string | Record<string, unknown> | null;
  client_msg_id: string | null;
  created_at: Date;
  edited_at: Date | null;
  deleted_for_all_at: Date | null;
}

const MESSAGE_COLUMNS =
  'm.msg_id, m.conv_id, m.sender_id, m.kind, m.body, m.meta, m.client_msg_id, m.created_at, m.edited_at, m.deleted_for_all_at';

/**
 * Messages hidden for a given user: "deleted for me" rows plus everything at or
 * below their clear-chat pointer (`cleared_before_message_id`). Two placeholders,
 * both bound to the viewer's user id.
 */
const VISIBLE_TO_USER = `NOT EXISTS (SELECT 1 FROM chat_message_deletions d
  WHERE d.msg_id = m.msg_id AND d.user_id = ?)
  AND m.msg_id > COALESCE((SELECT cp.cleared_before_message_id
    FROM chat_conversation_participants cp
    WHERE cp.conv_id = m.conv_id AND cp.user_id = ?), 0)`;

function parseMeta(value: MessageRow['meta']): Record<string, unknown> | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'object') return value;
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function toIso(value: Date | string | null): string | null {
  if (value === null) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function mapMessage(row: MessageRow): ChatMessage {
  const deleted = row.deleted_for_all_at !== null;
  return {
    id: Number(row.msg_id),
    conversationId: Number(row.conv_id),
    senderId: Number(row.sender_id),
    kind: row.kind,
    // Delete-for-everyone leaves a tombstone: content masked, flag set.
    body: deleted ? '' : row.body,
    meta: deleted ? null : parseMeta(row.meta),
    clientMsgId: row.client_msg_id,
    createdAt: toIso(row.created_at)!,
    editedAt: deleted ? null : toIso(row.edited_at),
    deletedForAll: deleted,
    reactions: [],
  };
}

interface AttachmentRow {
  att_id: number | string;
  conv_id: number | string;
  uploader_id: number | string;
  msg_id: number | string | null;
  kind: MediaMessageKind;
  file_name: string;
  mime_type: string;
  size_bytes: number | string;
  storage_key: string;
  created_at: Date;
}

function mapAttachment(row: AttachmentRow): ChatAttachmentRecord {
  return {
    id: Number(row.att_id),
    conversationId: Number(row.conv_id),
    uploaderId: Number(row.uploader_id),
    messageId: row.msg_id === null ? null : Number(row.msg_id),
    kind: row.kind,
    fileName: row.file_name,
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes),
    storageKey: row.storage_key,
    createdAt: toIso(row.created_at)!,
  };
}

export const chatRepository: ChatRepository = {
  async getOrCreateDirect(userA, userB) {
    const key = `${Math.min(userA, userB)}:${Math.max(userA, userB)}`;
    await databaseClient.execute(
      `INSERT IGNORE INTO chat_conversations (type, direct_key) VALUES ('direct', ?)`,
      [key],
    );
    const rows = await databaseClient.query<{ conv_id: number | string }>(
      'SELECT conv_id FROM chat_conversations WHERE direct_key = ? LIMIT 1',
      [key],
    );
    const id = Number(rows[0]?.conv_id);
    if (!id) throw new Error('Conversation upsert failed');
    await databaseClient.execute(
      `INSERT IGNORE INTO chat_conversation_participants (conv_id, user_id) VALUES (?, ?), (?, ?)`,
      [id, userA, id, userB],
    );
    return id;
  },

  async findParticipants(conversationId) {
    const rows = await databaseClient.query<{
      conv_id: number | string;
      user_id: number | string;
      last_delivered_message_id: number | string;
      last_read_message_id: number | string;
    }>(
      `SELECT conv_id, user_id, last_delivered_message_id, last_read_message_id
         FROM chat_conversation_participants WHERE conv_id = ?`,
      [conversationId],
    );
    return rows.map((r) => ({
      conversationId: Number(r.conv_id),
      userId: Number(r.user_id),
      lastDeliveredMessageId: Number(r.last_delivered_message_id),
      lastReadMessageId: Number(r.last_read_message_id),
    }));
  },

  async listConversations(userId, { limit, offset }) {
    const rows = await databaseClient.query<{
      conv_id: number | string;
      last_message_at: Date | null;
      my_last_read: number | string;
      other_id: number | string;
      other_fname: string;
      other_lname: string;
      other_last_read: number | string;
      other_last_delivered: number | string;
      last_visible_id: number | string | null;
      unread_count: number | string;
    }>(
      `SELECT c.conv_id, c.last_message_at, p.last_read_message_id AS my_last_read,
              o.user_id AS other_id, u.fname AS other_fname, u.lname AS other_lname,
              o.last_read_message_id AS other_last_read,
              o.last_delivered_message_id AS other_last_delivered,
              (SELECT m.msg_id FROM chat_messages m
                 WHERE m.conv_id = c.conv_id AND ${VISIBLE_TO_USER}
                 ORDER BY m.msg_id DESC LIMIT 1) AS last_visible_id,
              (SELECT COUNT(*) FROM chat_messages m
                 WHERE m.conv_id = c.conv_id AND m.msg_id > p.last_read_message_id
                   AND m.sender_id <> ? AND ${VISIBLE_TO_USER}) AS unread_count
         FROM chat_conversation_participants p
         JOIN chat_conversations c ON c.conv_id = p.conv_id
         JOIN chat_conversation_participants o ON o.conv_id = c.conv_id AND o.user_id <> p.user_id
         JOIN \`user\` u ON u.use_id = o.user_id
        WHERE p.user_id = ? AND c.last_message_id IS NOT NULL
          AND c.last_message_id > p.cleared_before_message_id
        ORDER BY c.last_message_at DESC, c.conv_id DESC
        LIMIT ? OFFSET ?`,
      [userId, userId, userId, userId, userId, userId, limit, offset],
    );
    const totals = await databaseClient.query<{ total: number | string }>(
      `SELECT COUNT(*) AS total FROM chat_conversation_participants p
         JOIN chat_conversations c ON c.conv_id = p.conv_id
        WHERE p.user_id = ? AND c.last_message_id IS NOT NULL
          AND c.last_message_id > p.cleared_before_message_id`,
      [userId],
    );
    return {
      total: Number(totals[0]?.total ?? 0),
      rows: rows.map((r) => ({
        conversationId: Number(r.conv_id),
        lastMessageAt: toIso(r.last_message_at),
        myLastReadMessageId: Number(r.my_last_read),
        otherUser: { id: Number(r.other_id), firstName: r.other_fname, lastName: r.other_lname },
        otherLastReadMessageId: Number(r.other_last_read),
        otherLastDeliveredMessageId: Number(r.other_last_delivered),
        lastVisibleMessageId: r.last_visible_id === null ? null : Number(r.last_visible_id),
        unreadCount: Number(r.unread_count),
      })),
    };
  },

  async findMessagesByIds(ids) {
    if (ids.length === 0) return [];
    const rows = await databaseClient.query<MessageRow>(
      `SELECT ${MESSAGE_COLUMNS} FROM chat_messages m WHERE m.msg_id IN (?)`,
      [ids],
    );
    return rows.map(mapMessage);
  },

  async findMessagesBefore(conversationId, userId, before, limit) {
    const rows = await databaseClient.query<MessageRow>(
      `SELECT ${MESSAGE_COLUMNS} FROM chat_messages m
        WHERE m.conv_id = ? AND m.msg_id < ? AND ${VISIBLE_TO_USER}
        ORDER BY m.msg_id DESC LIMIT ?`,
      [conversationId, before ?? Number.MAX_SAFE_INTEGER, userId, userId, limit],
    );
    return rows.map(mapMessage);
  },

  async findMessagesAfter(conversationId, userId, after, limit) {
    const rows = await databaseClient.query<MessageRow>(
      `SELECT ${MESSAGE_COLUMNS} FROM chat_messages m
        WHERE m.conv_id = ? AND m.msg_id > ? AND ${VISIBLE_TO_USER}
        ORDER BY m.msg_id ASC LIMIT ?`,
      [conversationId, after, userId, userId, limit],
    );
    return rows.map(mapMessage);
  },

  async findMessageById(id) {
    const rows = await databaseClient.query<MessageRow>(
      `SELECT ${MESSAGE_COLUMNS} FROM chat_messages m WHERE m.msg_id = ? LIMIT 1`,
      [id],
    );
    return rows[0] ? mapMessage(rows[0]) : null;
  },

  async findByClientMsgId(senderId, clientMsgId) {
    const rows = await databaseClient.query<MessageRow>(
      `SELECT ${MESSAGE_COLUMNS} FROM chat_messages m
        WHERE m.sender_id = ? AND m.client_msg_id = ? LIMIT 1`,
      [senderId, clientMsgId],
    );
    return rows[0] ? mapMessage(rows[0]) : null;
  },

  async insertMessage(data) {
    const result = await databaseClient.execute(
      `INSERT INTO chat_messages (conv_id, sender_id, kind, body, meta, client_msg_id)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        data.conversationId,
        data.senderId,
        data.kind,
        data.body,
        data.meta ? JSON.stringify(data.meta) : null,
        data.clientMsgId ?? null,
      ],
    );
    const id = Number(result.insertId);
    await databaseClient.execute(
      `UPDATE chat_conversations c
         JOIN chat_messages m ON m.msg_id = ?
          SET c.last_message_id = m.msg_id, c.last_message_at = m.created_at
        WHERE c.conv_id = ? AND (c.last_message_id IS NULL OR c.last_message_id < m.msg_id)`,
      [id, data.conversationId],
    );
    // Sender has obviously seen their own message.
    await databaseClient.execute(
      `UPDATE chat_conversation_participants
          SET last_read_message_id = GREATEST(last_read_message_id, ?),
              last_delivered_message_id = GREATEST(last_delivered_message_id, ?)
        WHERE conv_id = ? AND user_id = ?`,
      [id, id, data.conversationId, data.senderId],
    );
    const created = await this.findMessageById(id);
    if (!created) throw new Error('Message insert failed');
    return created;
  },

  async markDelivered(conversationId, userId, messageId) {
    await databaseClient.execute(
      `UPDATE chat_conversation_participants
          SET last_delivered_message_id = GREATEST(last_delivered_message_id, ?)
        WHERE conv_id = ? AND user_id = ?`,
      [messageId, conversationId, userId],
    );
  },

  async markRead(conversationId, userId, messageId) {
    await databaseClient.execute(
      `UPDATE chat_conversation_participants
          SET last_read_message_id = GREATEST(last_read_message_id, ?),
              last_delivered_message_id = GREATEST(last_delivered_message_id, ?),
              last_read_at = CURRENT_TIMESTAMP(3)
        WHERE conv_id = ? AND user_id = ?`,
      [messageId, messageId, conversationId, userId],
    );
  },

  async latestMessageId(conversationId) {
    const rows = await databaseClient.query<{ id: number | string | null }>(
      'SELECT MAX(msg_id) AS id FROM chat_messages WHERE conv_id = ?',
      [conversationId],
    );
    const id = rows[0]?.id;
    return id === null || id === undefined ? null : Number(id);
  },

  async deleteForUser(messageId, userId) {
    await databaseClient.execute(
      'INSERT IGNORE INTO chat_message_deletions (msg_id, user_id) VALUES (?, ?)',
      [messageId, userId],
    );
  },

  async clearConversation(conversationId, userId) {
    await databaseClient.execute(
      `UPDATE chat_conversation_participants p
          SET p.cleared_before_message_id = (
                SELECT COALESCE(MAX(m.msg_id), 0) FROM chat_messages m WHERE m.conv_id = p.conv_id),
              p.last_read_message_id = GREATEST(p.last_read_message_id, (
                SELECT COALESCE(MAX(m.msg_id), 0) FROM chat_messages m WHERE m.conv_id = p.conv_id)),
              p.last_delivered_message_id = GREATEST(p.last_delivered_message_id, (
                SELECT COALESCE(MAX(m.msg_id), 0) FROM chat_messages m WHERE m.conv_id = p.conv_id))
        WHERE p.conv_id = ? AND p.user_id = ?`,
      [conversationId, userId],
    );
  },

  async unreadTotal(userId) {
    const rows = await databaseClient.query<{ total: number | string | null }>(
      `SELECT COUNT(*) AS total
         FROM chat_conversation_participants p
         JOIN chat_messages m ON m.conv_id = p.conv_id
        WHERE p.user_id = ? AND m.msg_id > p.last_read_message_id AND m.sender_id <> ?
          AND m.deleted_for_all_at IS NULL AND ${VISIBLE_TO_USER}`,
      [userId, userId, userId, userId],
    );
    return Number(rows[0]?.total ?? 0);
  },

  async insertAttachment(data) {
    const result = await databaseClient.execute(
      `INSERT INTO chat_attachments
         (conv_id, uploader_id, kind, file_name, mime_type, size_bytes, storage_key)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        data.conversationId,
        data.uploaderId,
        data.kind,
        data.fileName,
        data.mimeType,
        data.sizeBytes,
        data.storageKey,
      ],
    );
    const id = Number(result.insertId);
    const created = await this.findAttachmentById(id);
    if (!created) throw new Error('Attachment insert failed');
    return created;
  },

  async findAttachmentById(id) {
    const rows = await databaseClient.query<AttachmentRow>(
      `SELECT att_id, conv_id, uploader_id, msg_id, kind, file_name, mime_type,
              size_bytes, storage_key, created_at
         FROM chat_attachments WHERE att_id = ? LIMIT 1`,
      [id],
    );
    return rows[0] ? mapAttachment(rows[0]) : null;
  },

  async attachToMessage(attachmentId, messageId) {
    await databaseClient.execute(
      'UPDATE chat_attachments SET msg_id = ? WHERE att_id = ?',
      [messageId, attachmentId],
    );
  },

  async attachmentForMessage(messageId) {
    const rows = await databaseClient.query<AttachmentRow>(
      `SELECT att_id, conv_id, uploader_id, msg_id, kind, file_name, mime_type,
              size_bytes, storage_key, created_at
         FROM chat_attachments WHERE msg_id = ? LIMIT 1`,
      [messageId],
    );
    return rows[0] ? mapAttachment(rows[0]) : null;
  },

  async updateMessageText(messageId, body) {
    await databaseClient.execute(
      `UPDATE chat_messages
          SET body = ?, edited_at = CURRENT_TIMESTAMP(3)
        WHERE msg_id = ? AND deleted_for_all_at IS NULL`,
      [body, messageId],
    );
  },

  async markDeletedForAll(messageId) {
    await databaseClient.execute(
      'UPDATE chat_messages SET deleted_for_all_at = CURRENT_TIMESTAMP(3) WHERE msg_id = ?',
      [messageId],
    );
  },

  async upsertReaction(messageId, userId, emoji) {
    await databaseClient.execute(
      `INSERT INTO chat_message_reactions (msg_id, user_id, emoji)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE emoji = VALUES(emoji)`,
      [messageId, userId, emoji],
    );
  },

  async deleteReaction(messageId, userId) {
    await databaseClient.execute(
      'DELETE FROM chat_message_reactions WHERE msg_id = ? AND user_id = ?',
      [messageId, userId],
    );
  },

  async reactionsForMessages(ids) {
    const map = new Map<number, MessageReaction[]>();
    if (ids.length === 0) return map;
    const rows = await databaseClient.query<{
      msg_id: number | string;
      user_id: number | string;
      emoji: string;
    }>(
      `SELECT msg_id, user_id, emoji FROM chat_message_reactions
        WHERE msg_id IN (?) ORDER BY created_at`,
      [ids],
    );
    for (const row of rows) {
      const id = Number(row.msg_id);
      const list = map.get(id) ?? [];
      list.push({ userId: Number(row.user_id), emoji: row.emoji });
      map.set(id, list);
    }
    return map;
  },

  async pinMessage(conversationId, messageId, userId) {
    await databaseClient.execute(
      'INSERT IGNORE INTO chat_message_pins (conv_id, msg_id, pinned_by) VALUES (?, ?, ?)',
      [conversationId, messageId, userId],
    );
  },

  async unpinMessage(conversationId, messageId) {
    await databaseClient.execute(
      'DELETE FROM chat_message_pins WHERE conv_id = ? AND msg_id = ?',
      [conversationId, messageId],
    );
  },

  async pinnedMessageIds(conversationId) {
    const rows = await databaseClient.query<{ msg_id: number | string }>(
      'SELECT msg_id FROM chat_message_pins WHERE conv_id = ?',
      [conversationId],
    );
    return new Set(rows.map((r) => Number(r.msg_id)));
  },

  async listPinnedMessages(conversationId, userId) {
    const rows = await databaseClient.query<
      MessageRow & { pinned_by: number | string; pinned_at: Date }
    >(
      `SELECT ${MESSAGE_COLUMNS}, p.pinned_by, p.created_at AS pinned_at
         FROM chat_message_pins p
         JOIN chat_messages m ON m.msg_id = p.msg_id
        WHERE p.conv_id = ? AND ${VISIBLE_TO_USER}
        ORDER BY p.created_at DESC`,
      [conversationId, userId, userId],
    );
    return rows.map((r) => ({
      message: mapMessage(r),
      pinnedBy: Number(r.pinned_by),
      pinnedAt: toIso(r.pinned_at)!,
    }));
  },

  async searchMessages(conversationId, userId, q, before, limit) {
    const rows = await databaseClient.query<MessageRow>(
      `SELECT ${MESSAGE_COLUMNS} FROM chat_messages m
        WHERE m.conv_id = ? AND m.msg_id < ? AND ${VISIBLE_TO_USER}
          AND m.deleted_for_all_at IS NULL AND m.kind IN ('text', 'image', 'video', 'file')
          AND m.body LIKE ? ESCAPE '\\\\'
        ORDER BY m.msg_id DESC LIMIT ?`,
      [conversationId, before ?? Number.MAX_SAFE_INTEGER, userId, userId, `%${q}%`, limit],
    );
    return rows.map(mapMessage);
  },
};
