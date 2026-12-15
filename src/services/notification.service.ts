import { AppError } from '../common/errors/app-error.js';
import type {
  CreateNotificationInput,
  Notification,
  NotificationList,
  NotificationListQuery,
} from '../entities/notification.types.js';
import type { RealtimeNotifier } from '../entities/realtime.types.js';
import { NOTIFICATION_EVENTS } from '../realtime/events.js';
import { realtimeGateway } from '../realtime/gateway.js';
import {
  notificationRepository,
  type NotificationRepository,
} from '../repositories/notification.repository.js';

export interface NotificationServiceDeps {
  notices: NotificationRepository;
  notifier: RealtimeNotifier;
}

const pageMeta = (page: number, limit: number, total: number) => ({
  page,
  limit,
  total,
  totalPages: Math.ceil(total / limit),
});

export function partyLabel(
  user: { firstName?: string | null; lastName?: string | null; name?: string } | null | undefined,
) {
  if (!user) return 'Someone';
  const named = user.name?.trim();
  if (named) return named;
  const joined = [user.firstName, user.lastName].filter(Boolean).join(' ').trim();
  return joined || 'Someone';
}

export function createNotificationService(deps: NotificationServiceDeps) {
  const { notices, notifier } = deps;

  const push = (notice: Notification) => {
    try {
      notifier.toUser(notice.userId, NOTIFICATION_EVENTS.NEW, { notification: notice });
    } catch {
      // Realtime is best effort — the row is already stored.
    }
  };

  const service = {
    /**
     * Persist then push. Never throws: a notification failure must not roll
     * back the friend request or the chat message that triggered it.
     */
    async createAndPush(input: CreateNotificationInput): Promise<Notification | null> {
      try {
        const notice = await notices.create(input);
        push(notice);
        return notice;
      } catch (error) {
        console.error('Failed to store notification:', error);
        return null;
      }
    },

    async list(userId: number, query: NotificationListQuery): Promise<NotificationList> {
      const page = await notices.listForUser(
        userId,
        { page: query.page, pageSize: query.limit },
        query.after,
      );
      const unreadCount = await notices.unreadCount(userId);
      return {
        notifications: page.items,
        unreadCount,
        ...pageMeta(query.after !== undefined ? 1 : query.page, query.limit, page.totalItems),
      };
    },

    async unreadCount(userId: number) {
      return { unreadCount: await notices.unreadCount(userId) };
    },

    async markRead(userId: number, id: number) {
      const existing = await notices.findByIdForUser(id, userId);
      if (!existing) throw AppError.notFound('Notification not found');
      const notice = (await notices.markRead(id, userId)) ?? existing;
      return { notification: notice };
    },

    async markAllRead(userId: number) {
      const updated = await notices.markAllRead(userId);
      return { updated };
    },

    async markEntityRead(userId: number, entityType: string, entityId: number) {
      try {
        await notices.markEntityRead(userId, entityType, entityId);
      } catch (error) {
        console.error('Failed to mark notification entity read:', error);
      }
    },
  };
  return service;
}

export type NotificationService = ReturnType<typeof createNotificationService>;

export const notificationService = createNotificationService({
  notices: notificationRepository,
  notifier: realtimeGateway,
});
