import { databaseClient, type MysqlTransactionContext } from '../database/client.js';
import type { ChatParty } from '../entities/chat.types.js';

/**
 * Who-may-talk-to-whom lookups for chat + calls + presence. The gate is an
 * `accepted` row in `connections` (member↔guide, either direction) OR a
 * `friendships` row (any two users), and no `user_blocks` row in either
 * direction. Uses only member_id/guide_id/status so it works
 * with or without the optional connections.trip_id column.
 */
export interface RelationshipRepository {
  areConnected(userA: number, userB: number): Promise<boolean>;
  /** User ids with an accepted connection or a friendship with `userId` (presence fan-out). */
  connectedUserIds(userId: number): Promise<number[]>;
  isBlockedEitherWay(userA: number, userB: number): Promise<boolean>;
  /** Inserts the block and, in the same transaction, removes friendship + pending friend requests both ways. */
  block(blockerId: number, blockedId: number): Promise<void>;
  unblock(blockerId: number, blockedId: number): Promise<void>;
  listBlocked(blockerId: number): Promise<(ChatParty & { blockedAt: string })[]>;
  /** Active (not pending/suspended/deleted) user's public info, or null. */
  findActiveParty(userId: number): Promise<ChatParty | null>;
}

export const relationshipRepository: RelationshipRepository = {
  async areConnected(userA, userB) {
    const rows = await databaseClient.query(
      `SELECT 1 AS ok FROM connections
        WHERE status = 'accepted'
          AND ((member_id = ? AND guide_id = ?) OR (member_id = ? AND guide_id = ?))
       UNION ALL
       SELECT 1 AS ok FROM friendships WHERE user_low = ? AND user_high = ?
       LIMIT 1`,
      [userA, userB, userB, userA, Math.min(userA, userB), Math.max(userA, userB)],
    );
    return rows.length > 0;
  },

  async connectedUserIds(userId) {
    const rows = await databaseClient.query<{ other_id: number | string }>(
      `SELECT IF(member_id = ?, guide_id, member_id) AS other_id
         FROM connections
        WHERE status = 'accepted' AND (member_id = ? OR guide_id = ?)
       UNION
       SELECT IF(user_low = ?, user_high, user_low) AS other_id
         FROM friendships
        WHERE user_low = ? OR user_high = ?`,
      [userId, userId, userId, userId, userId, userId],
    );
    return rows.map((r) => Number(r.other_id));
  },

  async isBlockedEitherWay(userA, userB) {
    const rows = await databaseClient.query(
      `SELECT 1 AS ok FROM user_blocks
        WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)
        LIMIT 1`,
      [userA, userB, userB, userA],
    );
    return rows.length > 0;
  },

  async block(blockerId, blockedId) {
    await databaseClient.transaction(async (tx) => {
      const conn = (tx as MysqlTransactionContext).connection;
      await conn.query('INSERT IGNORE INTO user_blocks (blocker_id, blocked_id) VALUES (?, ?)', [
        blockerId,
        blockedId,
      ]);
      await conn.query('DELETE FROM friendships WHERE user_low = ? AND user_high = ?', [
        Math.min(blockerId, blockedId),
        Math.max(blockerId, blockedId),
      ]);
      await conn.query(
        `UPDATE friend_requests SET status = 'cancelled', responded_at = CURRENT_TIMESTAMP(3)
          WHERE status = 'pending'
            AND ((requester_id = ? AND recipient_id = ?) OR (requester_id = ? AND recipient_id = ?))`,
        [blockerId, blockedId, blockedId, blockerId],
      );
    });
  },

  async unblock(blockerId, blockedId) {
    await databaseClient.execute(
      'DELETE FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?',
      [blockerId, blockedId],
    );
  },

  async listBlocked(blockerId) {
    const rows = await databaseClient.query<{
      use_id: number | string;
      fname: string;
      lname: string;
      created_at: Date;
    }>(
      `SELECT u.use_id, u.fname, u.lname, b.created_at
         FROM user_blocks b JOIN \`user\` u ON u.use_id = b.blocked_id
        WHERE b.blocker_id = ? ORDER BY b.created_at DESC`,
      [blockerId],
    );
    return rows.map((r) => ({
      id: Number(r.use_id),
      firstName: r.fname,
      lastName: r.lname,
      blockedAt: new Date(r.created_at).toISOString(),
    }));
  },

  async findActiveParty(userId) {
    const rows = await databaseClient.query<{
      use_id: number | string;
      fname: string;
      lname: string;
    }>(
      `SELECT use_id, fname, lname FROM \`user\`
        WHERE use_id = ? AND active = 1 AND isdel = 0 AND suspend = 0 LIMIT 1`,
      [userId],
    );
    const row = rows[0];
    return row ? { id: Number(row.use_id), firstName: row.fname, lastName: row.lname } : null;
  },
};
