/** Realtime chat domain types (1:1 conversations between connected members). */

export const MESSAGE_KINDS = ['text', 'call', 'system'] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];

/** Delivery state of a message from the sender's point of view. */
export type MessageStatus = 'sent' | 'delivered' | 'read';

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
  /** Extra data for `call` messages (callId, type, status, durationSec). */
  meta: Record<string, unknown> | null;
  /** Sender's temporary id echoed back so clients can swap optimistic bubbles. */
  clientMsgId: string | null;
  createdAt: string;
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
  text: string;
  clientMsgId?: string | undefined;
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
