import type { ResultSetHeader } from 'mysql2/promise';
import { databaseClient, type MysqlTransactionContext } from '../database/client.js';
import type {
  BlockDirection,
  CardFriendStatus,
  FriendCounts,
  FriendListFilters,
  FriendListItem,
  FriendRequestDirection,
  FriendRequestItem,
  FriendRequestRecord,
  FriendRequestStatus,
  FriendUser,
} from '../entities/friend.types.js';
import type { Page, PageRequest } from './repository.interface.js';

/** Friend list row before the service adds the live `online` flag. */
export type StoredFriend = Omit<FriendListItem, 'online'>;

export interface FriendRepository {
  /** Active (not pending/suspended/deleted), non-admin user, or null. */
  findUser(userId: number): Promise<FriendUser | null>;
  /** ISO timestamp of the friendship, or null when the pair are not friends. */
  friendsSince(userA: number, userB: number): Promise<string | null>;
  /** All friend ids of a user (any account state). */
  friendIds(userId: number): Promise<number[]>;
  /** The single pending request between two users, either direction. */
  findPendingBetween(userA: number, userB: number): Promise<FriendRequestRecord | null>;
  /** Latest declined request requester → recipient (re-send cooldown). */
  findLastDeclined(requesterId: number, recipientId: number): Promise<FriendRequestRecord | null>;
  /** null when a pending request for the pair already exists (race-safe unique key). */
  createRequest(requesterId: number, recipientId: number): Promise<FriendRequestRecord | null>;
  /**
   * In ONE transaction: marks the pending request accepted and inserts the
   * friendship. Returns the friendship timestamp, or null when the request
   * was no longer pending.
   */
  acceptRequest(requestId: number): Promise<string | null>;
  /** pending → declined/cancelled. False when it was no longer pending. */
  closeRequest(
    requestId: number,
    status: Extract<FriendRequestStatus, 'declined' | 'cancelled'>,
  ): Promise<boolean>;
  /** True when a friendship row was deleted. */
  removeFriendship(userA: number, userB: number): Promise<boolean>;
  listFriends(
    userId: number,
    filters: FriendListFilters,
    request: PageRequest,
  ): Promise<Page<StoredFriend>>;
  listRequests(
    userId: number,
    direction: FriendRequestDirection,
    request: PageRequest,
  ): Promise<Page<FriendRequestItem>>;
  counts(userId: number): Promise<FriendCounts>;
  /** Marks all pending incoming requests as seen; returns how many changed. */
  markIncomingSeen(userId: number): Promise<number>;
  mutualCount(userA: number, userB: number): Promise<number>;
  blockDirection(userId: number, otherUserId: number): Promise<BlockDirection>;
  /** Card statuses of `ids` relative to `viewerId`; ids without a relation are omitted. */
  statusesAmong(
    viewerId: number,
    ids: number[],
  ): Promise<Map<number, Exclude<CardFriendStatus, 'none'>>>;
}

/** Who can have friends: active accounts that are not admins (alias `u`). */
export const FRIENDABLE_USER_CLAUSE = `u.active = 1 AND u.isdel = 0 AND u.suspend = 0
       AND COALESCE(u.role, '') <> 'admin' AND COALESCE(u.roles, 3) <> 1`;

const USER_COLUMNS = `u.use_id, u.fname, u.lname, u.username, u.role,
       COALESCE(gp.profile_image_url, u.profile_img) AS profile_image,
       c.con_id AS country_id, c.code AS country_code, c.name AS country_name,
       NULLIF(u.fadd1_cit_id, '') AS city`;

const USER_JOINS = `LEFT JOIN guide_profiles gp ON gp.user_id = u.use_id AND gp.profile_status = 'published'
  LEFT JOIN countries c ON c.con_id = NULLIF(u.fadd1_con_id, 0)`;

const REQUEST_COLUMNS =
  'request_id, requester_id, recipient_id, status, created_at, responded_at, seen_at';

interface UserRow {
  use_id: number | string;
  fname: string;
  lname: string;
  username: string | null;
  role: string | null;
  profile_image: string | null;
  country_id: number | null;
  country_code: string | null;
  country_name: string | null;
  city: string | null;
}

interface RequestRow {
  request_id: number | string;
  requester_id: number | string;
  recipient_id: number | string;
  status: FriendRequestStatus;
  created_at: Date;
  responded_at: Date | null;
  seen_at: Date | null;
}

const iso = (d: Date | string) => new Date(d).toISOString();

function mapUser(row: UserRow): FriendUser {
  return {
    id: Number(row.use_id),
    firstName: row.fname,
    lastName: row.lname,
    username: row.username || null,
    role: row.role === 'guide' ? 'guide' : 'member',
    profileImage: row.profile_image || null,
    country: row.country_id
      ? { id: Number(row.country_id), code: row.country_code, name: row.country_name ?? '' }
      : null,
    city: row.city || null,
  };
}

function mapRequest(row: RequestRow): FriendRequestRecord {
  return {
    id: Number(row.request_id),
    requesterId: Number(row.requester_id),
    recipientId: Number(row.recipient_id),
    status: row.status,
    createdAt: iso(row.created_at),
    respondedAt: row.responded_at ? iso(row.responded_at) : null,
    seenAt: row.seen_at ? iso(row.seen_at) : null,
  };
}

export const pairOf = (a: number, b: number): [number, number] => (a < b ? [a, b] : [b, a]);

const isDuplicateKey = (error: unknown) =>
  typeof error === 'object' &&
  error !== null &&
  (error as { code?: string }).code === 'ER_DUP_ENTRY';

export const friendRepository: FriendRepository = {
  async findUser(userId) {
    const rows = await databaseClient.query<UserRow>(
      `SELECT ${USER_COLUMNS} FROM \`user\` u ${USER_JOINS}
        WHERE u.use_id = ? AND ${FRIENDABLE_USER_CLAUSE} LIMIT 1`,
      [userId],
    );
    return rows[0] ? mapUser(rows[0]) : null;
  },

  async friendsSince(userA, userB) {
    const [low, high] = pairOf(userA, userB);
    const rows = await databaseClient.query<{ created_at: Date }>(
      'SELECT created_at FROM friendships WHERE user_low = ? AND user_high = ? LIMIT 1',
      [low, high],
    );
    return rows[0] ? iso(rows[0].created_at) : null;
  },

  async friendIds(userId) {
    const rows = await databaseClient.query<{ other_id: number | string }>(
      `SELECT IF(user_low = ?, user_high, user_low) AS other_id
         FROM friendships WHERE user_low = ? OR user_high = ?`,
      [userId, userId, userId],
    );
    return rows.map((r) => Number(r.other_id));
  },

  async findPendingBetween(userA, userB) {
    const rows = await databaseClient.query<RequestRow>(
      `SELECT ${REQUEST_COLUMNS} FROM friend_requests
        WHERE status = 'pending'
          AND ((requester_id = ? AND recipient_id = ?) OR (requester_id = ? AND recipient_id = ?))
        ORDER BY request_id DESC LIMIT 1`,
      [userA, userB, userB, userA],
    );
    return rows[0] ? mapRequest(rows[0]) : null;
  },

  async findLastDeclined(requesterId, recipientId) {
    const rows = await databaseClient.query<RequestRow>(
      `SELECT ${REQUEST_COLUMNS} FROM friend_requests
        WHERE requester_id = ? AND recipient_id = ? AND status = 'declined'
        ORDER BY responded_at DESC, request_id DESC LIMIT 1`,
      [requesterId, recipientId],
    );
    return rows[0] ? mapRequest(rows[0]) : null;
  },

  async createRequest(requesterId, recipientId) {
    try {
      const result = await databaseClient.execute(
        'INSERT INTO friend_requests (requester_id, recipient_id) VALUES (?, ?)',
        [requesterId, recipientId],
      );
      const rows = await databaseClient.query<RequestRow>(
        `SELECT ${REQUEST_COLUMNS} FROM friend_requests WHERE request_id = ? LIMIT 1`,
        [Number(result.insertId)],
      );
      if (!rows[0]) throw new Error('Friend request insert failed');
      return mapRequest(rows[0]);
    } catch (error) {
      if (isDuplicateKey(error)) return null;
      throw error;
    }
  },

  async acceptRequest(requestId) {
    return databaseClient.transaction(async (tx) => {
      const conn = (tx as MysqlTransactionContext).connection;
      const [rows] = await conn.query(
        `SELECT requester_id, recipient_id FROM friend_requests
          WHERE request_id = ? AND status = 'pending' FOR UPDATE`,
        [requestId],
      );
      const row = (rows as { requester_id: number; recipient_id: number }[])[0];
      if (!row) return null;
      await conn.query(
        `UPDATE friend_requests SET status = 'accepted', responded_at = CURRENT_TIMESTAMP(3)
          WHERE request_id = ?`,
        [requestId],
      );
      const [low, high] = pairOf(Number(row.requester_id), Number(row.recipient_id));
      await conn.query(
        `INSERT IGNORE INTO friendships (user_low, user_high, source) VALUES (?, ?, 'request')`,
        [low, high],
      );
      const [since] = await conn.query(
        'SELECT created_at FROM friendships WHERE user_low = ? AND user_high = ?',
        [low, high],
      );
      const created = (since as { created_at: Date }[])[0]?.created_at;
      return created ? iso(created) : new Date().toISOString();
    });
  },

  async closeRequest(requestId, status) {
    const result = await databaseClient.execute(
      `UPDATE friend_requests SET status = ?, responded_at = CURRENT_TIMESTAMP(3)
        WHERE request_id = ? AND status = 'pending'`,
      [status, requestId],
    );
    return result.affectedRows > 0;
  },

  async removeFriendship(userA, userB) {
    const [low, high] = pairOf(userA, userB);
    const result = await databaseClient.execute(
      'DELETE FROM friendships WHERE user_low = ? AND user_high = ?',
      [low, high],
    );
    return result.affectedRows > 0;
  },

  async listFriends(userId, filters, request) {
    const where: string[] = ['(f.user_low = ? OR f.user_high = ?)', FRIENDABLE_USER_CLAUSE];
    const params: unknown[] = [userId, userId];
    if (filters.q) {
      where.push(`CONCAT_WS(' ', u.fname, u.lname, u.username) LIKE ?`);
      params.push(`%${filters.q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`);
    }
    if (filters.onlyIds) {
      if (filters.onlyIds.length === 0) {
        return { items: [], page: request.page, pageSize: request.pageSize, totalItems: 0 };
      }
      where.push('u.use_id IN (?)');
      params.push(filters.onlyIds);
    }
    const from = `FROM friendships f
      JOIN \`user\` u ON u.use_id = IF(f.user_low = ?, f.user_high, f.user_low)
      ${USER_JOINS}
     WHERE ${where.join(' AND ')}`;
    const [countRow] = await databaseClient.query<{ total: number | string }>(
      `SELECT COUNT(*) AS total ${from}`,
      [userId, ...params],
    );
    const rows = await databaseClient.query<UserRow & { friends_since: Date }>(
      `SELECT ${USER_COLUMNS}, f.created_at AS friends_since ${from}
        ORDER BY u.fname, u.lname, u.use_id LIMIT ? OFFSET ?`,
      [userId, ...params, request.pageSize, (request.page - 1) * request.pageSize],
    );
    return {
      items: rows.map((r) => ({ ...mapUser(r), friendsSince: iso(r.friends_since) })),
      page: request.page,
      pageSize: request.pageSize,
      totalItems: Number(countRow?.total ?? 0),
    };
  },

  async listRequests(userId, direction, request) {
    const mine = direction === 'incoming' ? 'r.recipient_id' : 'r.requester_id';
    const other = direction === 'incoming' ? 'r.requester_id' : 'r.recipient_id';
    const from = `FROM friend_requests r
      JOIN \`user\` u ON u.use_id = ${other}
      ${USER_JOINS}
     WHERE ${mine} = ? AND r.status = 'pending' AND ${FRIENDABLE_USER_CLAUSE}`;
    const [countRow] = await databaseClient.query<{ total: number | string }>(
      `SELECT COUNT(*) AS total ${from}`,
      [userId],
    );
    const rows = await databaseClient.query<
      UserRow & { request_id: number | string; created_at: Date; seen_at: Date | null }
    >(
      `SELECT ${USER_COLUMNS}, r.request_id, r.created_at, r.seen_at ${from}
        ORDER BY r.request_id DESC LIMIT ? OFFSET ?`,
      [userId, request.pageSize, (request.page - 1) * request.pageSize],
    );
    return {
      items: rows.map((r) => ({
        id: Number(r.request_id),
        user: mapUser(r),
        createdAt: iso(r.created_at),
        seen: r.seen_at !== null,
      })),
      page: request.page,
      pageSize: request.pageSize,
      totalItems: Number(countRow?.total ?? 0),
    };
  },

  async counts(userId) {
    const [row] = await databaseClient.query<Record<string, number | string>>(
      `SELECT
         (SELECT COUNT(*) FROM friendships f
            JOIN \`user\` u ON u.use_id = IF(f.user_low = ?, f.user_high, f.user_low)
           WHERE (f.user_low = ? OR f.user_high = ?) AND ${FRIENDABLE_USER_CLAUSE}) AS friends,
         (SELECT COUNT(*) FROM friend_requests r JOIN \`user\` u ON u.use_id = r.requester_id
           WHERE r.recipient_id = ? AND r.status = 'pending' AND ${FRIENDABLE_USER_CLAUSE}) AS incoming,
         (SELECT COUNT(*) FROM friend_requests r JOIN \`user\` u ON u.use_id = r.recipient_id
           WHERE r.requester_id = ? AND r.status = 'pending' AND ${FRIENDABLE_USER_CLAUSE}) AS outgoing,
         (SELECT COUNT(*) FROM friend_requests r JOIN \`user\` u ON u.use_id = r.requester_id
           WHERE r.recipient_id = ? AND r.status = 'pending' AND r.seen_at IS NULL
             AND ${FRIENDABLE_USER_CLAUSE}) AS unseen`,
      [userId, userId, userId, userId, userId, userId],
    );
    return {
      friends: Number(row?.friends ?? 0),
      incomingRequests: Number(row?.incoming ?? 0),
      outgoingRequests: Number(row?.outgoing ?? 0),
      unseenRequests: Number(row?.unseen ?? 0),
    };
  },

  async markIncomingSeen(userId) {
    const result: ResultSetHeader = await databaseClient.execute(
      `UPDATE friend_requests SET seen_at = CURRENT_TIMESTAMP(3)
        WHERE recipient_id = ? AND status = 'pending' AND seen_at IS NULL`,
      [userId],
    );
    return result.affectedRows;
  },

  async mutualCount(userA, userB) {
    const [row] = await databaseClient.query<{ n: number | string }>(
      `SELECT COUNT(*) AS n FROM
         (SELECT IF(user_low = ?, user_high, user_low) AS fid FROM friendships
           WHERE user_low = ? OR user_high = ?) a
         JOIN
         (SELECT IF(user_low = ?, user_high, user_low) AS fid FROM friendships
           WHERE user_low = ? OR user_high = ?) b ON a.fid = b.fid
         JOIN \`user\` u ON u.use_id = a.fid
        WHERE ${FRIENDABLE_USER_CLAUSE}`,
      [userA, userA, userA, userB, userB, userB],
    );
    return Number(row?.n ?? 0);
  },

  async blockDirection(userId, otherUserId) {
    const rows = await databaseClient.query<{ blocker_id: number | string }>(
      `SELECT blocker_id FROM user_blocks
        WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)`,
      [userId, otherUserId, otherUserId, userId],
    );
    if (rows.length === 0) return 'none';
    return rows.some((r) => Number(r.blocker_id) === userId) ? 'by_me' : 'by_them';
  },

  async statusesAmong(viewerId, ids) {
    const result = new Map<number, Exclude<CardFriendStatus, 'none'>>();
    const unique = [...new Set(ids)].filter((id) => id !== viewerId);
    if (unique.length === 0) return result;
    const pending = await databaseClient.query<{
      requester_id: number | string;
      recipient_id: number | string;
    }>(
      `SELECT requester_id, recipient_id FROM friend_requests
        WHERE status = 'pending'
          AND ((requester_id = ? AND recipient_id IN (?)) OR (recipient_id = ? AND requester_id IN (?)))`,
      [viewerId, unique, viewerId, unique],
    );
    for (const r of pending) {
      const requester = Number(r.requester_id);
      if (requester === viewerId) result.set(Number(r.recipient_id), 'request_sent');
      else result.set(requester, 'request_received');
    }
    const friends = await databaseClient.query<{ other_id: number | string }>(
      `SELECT IF(user_low = ?, user_high, user_low) AS other_id FROM friendships
        WHERE (user_low = ? AND user_high IN (?)) OR (user_high = ? AND user_low IN (?))`,
      [viewerId, viewerId, unique, viewerId, unique],
    );
    for (const r of friends) result.set(Number(r.other_id), 'friends');
    return result;
  },
};
