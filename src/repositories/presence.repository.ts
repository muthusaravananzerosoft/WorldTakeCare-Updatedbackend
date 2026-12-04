import { databaseClient } from '../database/client.js';

export interface PresenceRepository {
  touchLastSeen(userId: number): Promise<string>;
  findLastSeen(userIds: number[]): Promise<Map<number, string>>;
}

export const presenceRepository: PresenceRepository = {
  async touchLastSeen(userId) {
    const now = new Date();
    await databaseClient.execute(
      `INSERT INTO user_presence (user_id, last_seen_at) VALUES (?, ?)
       ON DUPLICATE KEY UPDATE last_seen_at = VALUES(last_seen_at)`,
      [userId, now],
    );
    return now.toISOString();
  },

  async findLastSeen(userIds) {
    const result = new Map<number, string>();
    if (userIds.length === 0) return result;
    const rows = await databaseClient.query<{ user_id: number | string; last_seen_at: Date }>(
      'SELECT user_id, last_seen_at FROM user_presence WHERE user_id IN (?)',
      [userIds],
    );
    for (const row of rows)
      result.set(Number(row.user_id), new Date(row.last_seen_at).toISOString());
    return result;
  },
};
