import type { ResultSetHeader } from 'mysql2/promise';
import { databaseClient } from '../database/client.js';
import type {
  CreateNotificationInput,
  Notification,
  NotificationKind,
} from '../entities/notification.types.js';
import type { Page, PageRequest } from './repository.interface.js';

export interface NotificationRepository {
  create(input: CreateNotificationInput): Promise<Notification>;
  findByIdForUser(id: number, userId: number): Promise<Notification | null>;
  listForUser(
    userId: number,
    request: PageRequest,
    afterId?: number,
  ): Promise<Page<Notification>>;
  unreadCount(userId: number): Promise<number>;
  markRead(id: number, userId: number): Promise<Notification | null>;
  markAllRead(userId: number): Promise<number>;
  markEntityRead(userId: number, entityType: string, entityId: number): Promise<number>;
}

interface NotificationRow {
  notif_id: number | string;
  user_id: number | string;
  actor_id: number | string | null;
  kind: NotificationKind;
  title: string;
  body: string | null;
  href: string | null;
  entity_type: string | null;
  entity_id: number | string | null;
  read_at: Date | string | null;
  created_at: Date | string;
}

const COLUMNS = `notif_id, user_id, actor_id, kind, title, body, href,
       entity_type, entity_id, read_at, created_at`;

const iso = (value: Date | string | null) => {
  if (value === null) return null;
  const date = value instanceof Date ? value : new Date(value);
  return date.toISOString();
};

const mapRow = (row: NotificationRow): Notification => ({
  id: Number(row.notif_id),
  userId: Number(row.user_id),
  actorId: row.actor_id === null ? null : Number(row.actor_id),
  kind: row.kind,
  title: row.title,
  body: row.body,
  href: row.href,
  entityType: row.entity_type,
  entityId: row.entity_id === null ? null : Number(row.entity_id),
  readAt: iso(row.read_at),
  createdAt: iso(row.created_at)!,
});

async function loadById(id: number): Promise<Notification | null> {
  const rows = await databaseClient.query<NotificationRow>(
    `SELECT ${COLUMNS} FROM notifications WHERE notif_id = ? LIMIT 1`,
    [id],
  );
  return rows[0] ? mapRow(rows[0]) : null;
}

export const notificationRepository: NotificationRepository = {
  async create(input) {
    const result: ResultSetHeader = await databaseClient.execute(
      `INSERT INTO notifications
         (user_id, actor_id, kind, title, body, href, entity_type, entity_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         notif_id = LAST_INSERT_ID(notif_id),
         actor_id = VALUES(actor_id),
         title = VALUES(title),
         body = VALUES(body),
         href = VALUES(href),
         created_at = CURRENT_TIMESTAMP(3)`,
      [
        input.userId,
        input.actorId ?? null,
        input.kind,
        input.title,
        input.body ?? null,
        input.href ?? null,
        input.entityType ?? null,
        input.entityId ?? null,
      ],
    );
    const saved = await loadById(Number(result.insertId));
    if (!saved) throw new Error('Notification insert failed');
    return saved;
  },

  async findByIdForUser(id, userId) {
    const rows = await databaseClient.query<NotificationRow>(
      `SELECT ${COLUMNS} FROM notifications WHERE notif_id = ? AND user_id = ? LIMIT 1`,
      [id, userId],
    );
    return rows[0] ? mapRow(rows[0]) : null;
  },

  async listForUser(userId, request, afterId) {
    if (afterId !== undefined) {
      const items = await databaseClient.query<NotificationRow>(
        `SELECT ${COLUMNS} FROM notifications
          WHERE user_id = ? AND notif_id > ?
          ORDER BY notif_id ASC LIMIT 50`,
        [userId, afterId],
      );
      return {
        items: items.map(mapRow),
        page: 1,
        pageSize: items.length,
        totalItems: items.length,
      };
    }
    const [countRow] = await databaseClient.query<{ total: number | string }>(
      'SELECT COUNT(*) AS total FROM notifications WHERE user_id = ?',
      [userId],
    );
    const rows = await databaseClient.query<NotificationRow>(
      `SELECT ${COLUMNS} FROM notifications
        WHERE user_id = ?
        ORDER BY notif_id DESC LIMIT ? OFFSET ?`,
      [userId, request.pageSize, (request.page - 1) * request.pageSize],
    );
    return {
      items: rows.map(mapRow),
      page: request.page,
      pageSize: request.pageSize,
      totalItems: Number(countRow?.total ?? 0),
    };
  },

  async unreadCount(userId) {
    const [row] = await databaseClient.query<{ n: number | string }>(
      'SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL',
      [userId],
    );
    return Number(row?.n ?? 0);
  },

  async markRead(id, userId) {
    await databaseClient.execute(
      `UPDATE notifications SET read_at = CURRENT_TIMESTAMP(3)
        WHERE notif_id = ? AND user_id = ? AND read_at IS NULL`,
      [id, userId],
    );
    return notificationRepository.findByIdForUser(id, userId);
  },

  async markAllRead(userId) {
    const result = await databaseClient.execute(
      `UPDATE notifications SET read_at = CURRENT_TIMESTAMP(3)
        WHERE user_id = ? AND read_at IS NULL`,
      [userId],
    );
    return result.affectedRows;
  },

  async markEntityRead(userId, entityType, entityId) {
    const result = await databaseClient.execute(
      `UPDATE notifications SET read_at = CURRENT_TIMESTAMP(3)
        WHERE user_id = ? AND entity_type = ? AND entity_id = ? AND read_at IS NULL`,
      [userId, entityType, entityId],
    );
    return result.affectedRows;
  },
};
