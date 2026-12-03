/**
 * Copies legacy friends data into the new tables (see
 * database/migrations/2026-12-02b_friends.sql):
 *   user.friends CSV      → friendships        (one row per pair, symmetric)
 *   friend_request rows   → friend_requests     (status = pending)
 *
 * Idempotent: every imported pair is logged in `legacy_friends_import` and
 * skipped next time, and pairs that already have a friendship or ANY friend
 * request in the new tables are never touched. Legacy tables/columns are only
 * read, never changed.
 *
 *   npm run friends:migrate-legacy -- --dry-run   # print the plan only
 *   npm run friends:migrate-legacy                # write
 *   node dist/scripts/migrate-legacy-friends.js   # same, on the server after `npm run build`
 */
import type { MysqlTransactionContext } from '../database/client.js';
import { databaseClient } from '../database/client.js';
import { buildLegacyFriendPlan, pairKey } from './legacy-friends-etl.js';

const dryRun = process.argv.includes('--dry-run');

async function main() {
  const users = await databaseClient.query<{
    use_id: number | string;
    friends: string | null;
    isdel: number;
  }>('SELECT use_id, friends, isdel FROM `user`');
  const legacyRequests = await databaseClient.query<{
    requested_by: number | string;
    requested_to: number | string;
    requested_date: string | null;
  }>(
    'SELECT requested_by, requested_to, CAST(requested_date AS CHAR) AS requested_date FROM friend_request',
  );

  const validUserIds = new Set(
    users.filter((u) => Number(u.isdel) === 0).map((u) => Number(u.use_id)),
  );
  const plan = buildLegacyFriendPlan(
    users.map((u) => ({ id: Number(u.use_id), friendsCsv: u.friends })),
    legacyRequests.map((r) => ({
      requestedBy: Number(r.requested_by),
      requestedTo: Number(r.requested_to),
      requestedDate: r.requested_date,
    })),
    validUserIds,
  );

  const imported = new Set(
    (
      await databaseClient.query<{ pair_key: string }>('SELECT pair_key FROM legacy_friends_import')
    ).map((r) => r.pair_key),
  );
  const existingFriendships = new Set(
    (
      await databaseClient.query<{ user_low: number; user_high: number }>(
        'SELECT user_low, user_high FROM friendships',
      )
    ).map((r) => pairKey(Number(r.user_low), Number(r.user_high))),
  );
  const existingRequests = new Set(
    (
      await databaseClient.query<{ requester_id: number; recipient_id: number }>(
        'SELECT DISTINCT requester_id, recipient_id FROM friend_requests',
      )
    ).map((r) => pairKey(Number(r.requester_id), Number(r.recipient_id))),
  );

  const friendships = plan.friendships.filter((f) => {
    const key = pairKey(f.userLow, f.userHigh);
    return !imported.has(key) && !existingFriendships.has(key);
  });
  const friendKeys = new Set(friendships.map((f) => pairKey(f.userLow, f.userHigh)));
  const requests = plan.requests.filter((r) => {
    const key = pairKey(r.requesterId, r.recipientId);
    return (
      !imported.has(key) &&
      !existingFriendships.has(key) &&
      !existingRequests.has(key) &&
      !friendKeys.has(key)
    );
  });

  console.info('Legacy friends plan:', plan.stats);
  console.info(
    `To write now: ${friendships.length} friendships, ${requests.length} pending requests ` +
      `(skipped as already imported/existing: ${plan.friendships.length - friendships.length} friendships, ` +
      `${plan.requests.length - requests.length} requests)`,
  );
  if (dryRun) {
    console.info('Dry run — nothing written.');
    return;
  }

  await databaseClient.transaction(async (tx) => {
    const conn = (tx as MysqlTransactionContext).connection;
    for (const f of friendships) {
      await conn.query(
        `INSERT IGNORE INTO friendships (user_low, user_high, source) VALUES (?, ?, 'legacy')`,
        [f.userLow, f.userHigh],
      );
      await conn.query(
        `INSERT IGNORE INTO legacy_friends_import (pair_key, kind) VALUES (?, 'friendship')`,
        [pairKey(f.userLow, f.userHigh)],
      );
    }
    for (const r of requests) {
      await conn.query(
        `INSERT IGNORE INTO friend_requests (requester_id, recipient_id, status, source, created_at)
         VALUES (?, ?, 'pending', 'legacy', COALESCE(?, CURRENT_TIMESTAMP(3)))`,
        [r.requesterId, r.recipientId, r.createdAt],
      );
      await conn.query(
        `INSERT IGNORE INTO legacy_friends_import (pair_key, kind) VALUES (?, 'request')`,
        [pairKey(r.requesterId, r.recipientId)],
      );
    }
  });
  console.info(
    `Done: wrote ${friendships.length} friendships and ${requests.length} pending requests.`,
  );
}

main()
  .catch((error: unknown) => {
    console.error(
      'Legacy friends migration failed:',
      error instanceof Error ? error.message : error,
    );
    process.exitCode = 1;
  })
  .finally(() => databaseClient.disconnect());
