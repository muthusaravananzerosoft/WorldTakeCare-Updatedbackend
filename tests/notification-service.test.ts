import { describe, expect, it } from 'vitest';
import type {
  CreateNotificationInput,
  Notification,
} from '../src/entities/notification.types.js';
import { NOTIFICATION_EVENTS } from '../src/realtime/events.js';
import type { NotificationRepository } from '../src/repositories/notification.repository.js';
import { createNotificationService, partyLabel } from '../src/services/notification.service.js';

function setup() {
  const rows: Notification[] = [];
  let nextId = 1;
  const events: { userId: number; event: string; payload: unknown }[] = [];
  const unreadKey = (n: Pick<Notification, 'userId' | 'kind' | 'entityType' | 'entityId' | 'readAt'>) =>
    n.readAt === null && n.entityType && n.entityId != null
      ? `${n.userId}:${n.kind}:${n.entityType}:${n.entityId}`
      : null;

  const repo: NotificationRepository = {
    async create(input: CreateNotificationInput) {
      const draft: Notification = {
        id: nextId,
        userId: input.userId,
        actorId: input.actorId ?? null,
        kind: input.kind,
        title: input.title,
        body: input.body ?? null,
        href: input.href ?? null,
        entityType: input.entityType ?? null,
        entityId: input.entityId ?? null,
        readAt: null,
        createdAt: new Date().toISOString(),
      };
      const key = unreadKey(draft);
      if (key) {
        const existing = rows.find((r) => unreadKey(r) === key);
        if (existing) {
          existing.actorId = draft.actorId;
          existing.title = draft.title;
          existing.body = draft.body;
          existing.href = draft.href;
          existing.createdAt = draft.createdAt;
          return { ...existing };
        }
      }
      draft.id = nextId++;
      rows.push(draft);
      return { ...draft };
    },
    async findByIdForUser(id, userId) {
      return rows.find((r) => r.id === id && r.userId === userId) ?? null;
    },
    async listForUser(userId, request, afterId) {
      let items = rows.filter((r) => r.userId === userId);
      if (afterId !== undefined) items = items.filter((r) => r.id > afterId);
      else items = [...items].reverse();
      const page = items.slice(
        afterId !== undefined ? 0 : (request.page - 1) * request.pageSize,
        afterId !== undefined ? 50 : (request.page - 1) * request.pageSize + request.pageSize,
      );
      return { items: page.map((r) => ({ ...r })), page: request.page, pageSize: request.pageSize, totalItems: items.length };
    },
    async unreadCount(userId) {
      return rows.filter((r) => r.userId === userId && r.readAt === null).length;
    },
    async markRead(id, userId) {
      const row = rows.find((r) => r.id === id && r.userId === userId);
      if (!row) return null;
      row.readAt = new Date().toISOString();
      return { ...row };
    },
    async markAllRead(userId) {
      let n = 0;
      for (const row of rows) {
        if (row.userId === userId && row.readAt === null) {
          row.readAt = new Date().toISOString();
          n += 1;
        }
      }
      return n;
    },
    async markEntityRead(userId, entityType, entityId) {
      let n = 0;
      for (const row of rows) {
        if (row.userId === userId && row.entityType === entityType && row.entityId === entityId && row.readAt === null) {
          row.readAt = new Date().toISOString();
          n += 1;
        }
      }
      return n;
    },
  };

  const service = createNotificationService({
    notices: repo,
    notifier: {
      toUser(userId, event, payload) {
        events.push({ userId, event, payload });
      },
      toUserExcept() {},
      toSocket() {},
    },
  });
  return { rows, events, service };
}

describe('notification service', () => {
  it('stores a notice and pushes notification:new', async () => {
    const { service, events } = setup();
    const notice = await service.createAndPush({
      userId: 2,
      actorId: 1,
      kind: 'friend_request',
      title: 'New friend request',
      body: 'User1 Test wants to connect with you',
      href: '/friends/#incoming',
      entityType: 'friend_request',
      entityId: 9,
    });
    expect(notice?.userId).toBe(2);
    expect(events).toEqual([
      expect.objectContaining({ userId: 2, event: NOTIFICATION_EVENTS.NEW }),
    ]);
  });

  it('collapses a second unread notice for the same entity', async () => {
    const { service } = setup();
    const first = await service.createAndPush({
      userId: 2,
      kind: 'message',
      title: 'New message from A',
      body: 'Hi',
      entityType: 'conversation',
      entityId: 5,
    });
    const second = await service.createAndPush({
      userId: 2,
      kind: 'message',
      title: 'New message from A',
      body: 'Are you there?',
      entityType: 'conversation',
      entityId: 5,
    });
    expect(second?.id).toBe(first?.id);
    expect(second?.body).toBe('Are you there?');
    expect(await service.unreadCount(2)).toEqual({ unreadCount: 1 });
  });

  it('lists, marks one read, then mark-all', async () => {
    const { service } = setup();
    await service.createAndPush({ userId: 2, kind: 'friend_request', title: 'R1', entityType: 'friend_request', entityId: 1 });
    await service.createAndPush({ userId: 2, kind: 'friend_accepted', title: 'A1', entityType: 'friend_request', entityId: 2 });
    const listed = await service.list(2, { page: 1, limit: 30 });
    expect(listed.unreadCount).toBe(2);
    expect(listed.notifications).toHaveLength(2);
    await service.markRead(2, listed.notifications[0]!.id);
    expect(await service.unreadCount(2)).toEqual({ unreadCount: 1 });
    await service.markAllRead(2);
    expect(await service.unreadCount(2)).toEqual({ unreadCount: 0 });
  });

  it('partyLabel joins first and last name', () => {
    expect(partyLabel({ firstName: 'Ada', lastName: 'Lovelace' })).toBe('Ada Lovelace');
    expect(partyLabel(null)).toBe('Someone');
  });
});
