/** In-app bell notices. One row per recipient; Socket.io only pushes live copies. */

export const NOTIFICATION_KINDS = [
  'friend_request',
  'friend_accepted',
  'friend_declined',
  'friend_cancelled',
  'friend_removed',
  'message',
  'post_liked',
  'post_commented',
  'post_comment_replied',
  'post_comment_liked',
  'system',
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export interface Notification {
  id: number;
  userId: number;
  actorId: number | null;
  kind: NotificationKind;
  title: string;
  body: string | null;
  href: string | null;
  entityType: string | null;
  entityId: number | null;
  readAt: string | null;
  createdAt: string;
}

export interface CreateNotificationInput {
  userId: number;
  actorId?: number | null;
  kind: NotificationKind;
  title: string;
  body?: string | null;
  href?: string | null;
  entityType?: string | null;
  entityId?: number | null;
}

export interface NotificationListQuery {
  page: number;
  limit: number;
  /** Return only rows with id > after (polling catch-up). */
  after?: number | undefined;
}

export interface NotificationList {
  notifications: Notification[];
  unreadCount: number;
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}
