/** Friends module domain types (member ↔ member, member ↔ guide, guide ↔ guide). */

export const FRIEND_REQUEST_STATUSES = ['pending', 'accepted', 'declined', 'cancelled'] as const;
export type FriendRequestStatus = (typeof FRIEND_REQUEST_STATUSES)[number];

/**
 * Relationship of the viewer to another user, from the viewer's side:
 * - `friends`          — friendship exists
 * - `request_sent`     — viewer sent a pending request
 * - `request_received` — the other user sent the viewer a pending request
 * - `blocked`          — the viewer blocked this user
 * - `unavailable`      — the other user blocked the viewer (kept neutral on purpose)
 * - `self`             — the viewer's own id
 * - `none`             — nothing yet; a request can be sent
 */
export const FRIEND_STATUSES = [
  'none',
  'friends',
  'request_sent',
  'request_received',
  'blocked',
  'unavailable',
  'self',
] as const;
export type FriendStatus = (typeof FRIEND_STATUSES)[number];

/** Friend status shown on discovery cards and the public profile (no block info). */
export type CardFriendStatus = 'none' | 'friends' | 'request_sent' | 'request_received';

/** Public card of a user inside friends responses — never expose more. */
export interface FriendUser {
  id: number;
  firstName: string;
  lastName: string;
  username: string | null;
  role: 'member' | 'guide';
  profileImage: string | null;
  country: { id: number; code: string | null; name: string } | null;
  city: string | null;
}

export interface FriendListItem extends FriendUser {
  /** True when the friend has an open Socket.io connection. */
  online: boolean;
  friendsSince: string;
}

export interface FriendRequestRecord {
  id: number;
  requesterId: number;
  recipientId: number;
  status: FriendRequestStatus;
  createdAt: string;
  respondedAt: string | null;
  seenAt: string | null;
}

export interface FriendRequestItem {
  id: number;
  /** The other side: requester for incoming, recipient for outgoing. */
  user: FriendUser;
  createdAt: string;
  seen: boolean;
}

export type FriendRequestDirection = 'incoming' | 'outgoing';

export interface FriendCounts {
  friends: number;
  incomingRequests: number;
  outgoingRequests: number;
  /** Incoming requests the recipient has not opened yet (header badge). */
  unseenRequests: number;
}

export interface FriendListFilters {
  q?: string | undefined;
  /** When set, only these friend ids are listed (used by the `online` filter). */
  onlyIds?: number[] | undefined;
}

export type BlockDirection = 'none' | 'by_me' | 'by_them';
