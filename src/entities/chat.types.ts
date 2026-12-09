/** Realtime chat domain types (1:1 conversations between connected members). */

export const MESSAGE_KINDS = ['text', 'call', 'system', 'image', 'video', 'file'] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];

export const MEDIA_MESSAGE_KINDS = ['image', 'video', 'file'] as const;
export type MediaMessageKind = (typeof MEDIA_MESSAGE_KINDS)[number];

/** Delivery state of a message from the sender's point of view. */
export type MessageStatus = 'sent' | 'delivered' | 'read';

/** Public attachment info embedded in a media message's `meta.attachment`. */
export interface MessageAttachment {
  id: number;
  kind: MediaMessageKind;
  /** Authenticated download URL — only conversation participants can fetch it. */
  url: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

/** One user's emoji on a message (aggregated per user — each user holds one). */
export interface MessageReaction {
  userId: number;
  emoji: string;
}

/** Public user info embedded in chat/call payloads — never expose more. */
export interface ChatParty {
  id: number;
  firstName: string;
  lastName: string;
}

export interface ChatMessage {
  id: number;
  conversationId: number;
  senderId: number;
  kind: MessageKind;
  body: string;
  /** Extra data: `call` details for call bubbles, `attachment` for media. */
  meta: Record<string, unknown> | null;
  /** Sender's temporary id echoed back so clients can swap optimistic bubbles. */
  clientMsgId: string | null;
  createdAt: string;
  /** Set when the sender edited the text. */
  editedAt: string | null;
  /** Delete-for-everyone tombstone — body/meta are masked on read. */
  deletedForAll: boolean;
  /** Emoji reactions, one per reacting user. Empty when none. */
  reactions: MessageReaction[];
  /** Only meaningful for the viewer's own messages. */
  status?: MessageStatus;
}

export interface ConversationParticipantRecord {
  conversationId: number;
  userId: number;
  lastDeliveredMessageId: number;
  lastReadMessageId: number;
}

export interface ConversationRecord {
  id: number;
  type: 'direct';
  lastMessageId: number | null;
  lastMessageAt: string | null;
  createdAt: string;
}

/** One row of "my conversations". */
export interface ConversationSummary {
  id: number;
  type: 'direct';
  otherUser: ChatParty;
  lastMessage: ChatMessage | null;
  unreadCount: number;
  lastMessageAt: string | null;
  /** Other user's read/delivered pointers — lets the UI show ticks. */
  otherLastReadMessageId: number;
  otherLastDeliveredMessageId: number;
  /** False when the connection is gone or a block exists — UI disables the composer/call buttons. */
  canMessage: boolean;
}

export interface MessagePage {
  messages: ChatMessage[];
  /** Pass as `before` to load older messages; null when there are no more. */
  nextCursor: number | null;
}

export interface SendMessageInput {
  conversationId?: number | undefined;
  toUserId?: number | undefined;
  /** Caption for media messages; required text for `text` kind. */
  text?: string | undefined;
  /** attachmentId (from POST /attachments) turns this into a media message. */
  attachmentId?: number | undefined;
  clientMsgId?: string | undefined;
}

/** A row of chat_attachments. */
export interface ChatAttachmentRecord {
  id: number;
  conversationId: number;
  uploaderId: number;
  messageId: number | null;
  kind: MediaMessageKind;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  storageKey: string;
  createdAt: string;
}

export interface SendMessageResult {
  message: ChatMessage;
  /** Recipient user id (for realtime fan-out). */
  recipientId: number;
  /** True when the clientMsgId was already stored (retry) — do not re-broadcast. */
  duplicate: boolean;
}

export interface ReceiptUpdate {
  conversationId: number;
  /** User who delivered/read. */
  userId: number;
  /** The other participant (gets the receipt event). */
  otherUserId: number;
  messageId: number;
  at: string;
}
