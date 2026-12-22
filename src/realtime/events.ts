/**
 * Socket.io event names — the contract shared with the web app and mobile
 * apps. Payloads are documented in documentation/chat-and-calls.md.
 *
 * Client → server events accept an optional ack callback as the last
 * argument and always answer `{ ok: true, data }` or
 * `{ ok: false, error: { code, message, details? } }`.
 */
export const CHAT_EVENTS = {
  // client → server
  SEND: 'message:send',
  DELIVERED: 'message:delivered',
  READ: 'message:read',
  TYPING_START: 'typing:start',
  TYPING_STOP: 'typing:stop',
  // server → client
  MESSAGE_NEW: 'message:new',
  MESSAGE_DELETED: 'message:deleted',
  MESSAGE_EDITED: 'message:edited',
  MESSAGE_REACTION: 'message:reaction',
  MESSAGE_PINNED: 'message:pinned',
  MESSAGE_UNPINNED: 'message:unpinned',
  CONVERSATION_DELETED: 'conversation:deleted',
  // message:delivered / message:read / typing:* are also pushed server → client
  MESSAGE_DELIVERED: 'message:delivered',
  MESSAGE_READ: 'message:read',
} as const;

export const CALL_EVENTS = {
  // client → server
  INVITE: 'call:invite',
  RINGING: 'call:ringing',
  ACCEPT: 'call:accept',
  REJECT: 'call:reject',
  CANCEL: 'call:cancel',
  END: 'call:end',
  BUSY: 'call:busy',
  OFFER: 'webrtc:offer',
  ANSWER: 'webrtc:answer',
  ICE: 'webrtc:ice-candidate',
  // server → client
  INCOMING: 'call:incoming',
  OUTGOING: 'call:outgoing',
  ACCEPTED: 'call:accepted',
  ANSWERED_ELSEWHERE: 'call:answered-elsewhere',
  REJECTED: 'call:rejected',
  CANCELLED: 'call:cancelled',
  HANGUP: 'call:hangup',
  TIMEOUT: 'call:timeout',
  ENDED: 'call:ended',
} as const;

export const PRESENCE_EVENTS = {
  // client → server
  QUERY: 'presence:query',
  // server → client
  ONLINE: 'presence:online',
  OFFLINE: 'presence:offline',
} as const;

/** Friends — server → client only (all state changes go through REST /friends). */
export const FRIEND_EVENTS = {
  REQUEST: 'friend:request',
  ACCEPTED: 'friend:accepted',
  DECLINED: 'friend:declined',
  CANCELLED: 'friend:cancelled',
  REMOVED: 'friend:removed',
  COUNTS: 'friend:counts',
} as const;

/** Posts — server → client only (documentation/posts.md). */
export const POST_EVENTS = {
  COMMENTED: 'post:commented',
  COMMENT_REPLIED: 'post:comment_replied',
  LIKED: 'post:liked',
  COMMENT_LIKED: 'post:comment_liked',
  COUNTS: 'post:counts',
} as const;

/** In-app bell — server → client. REST GET /notifications is the source of history. */
export const NOTIFICATION_EVENTS = {
  NEW: 'notification:new',
} as const;

export const SYSTEM_EVENTS = {
  /** Sent once after a successful handshake. */
  READY: 'session:ready',
} as const;
