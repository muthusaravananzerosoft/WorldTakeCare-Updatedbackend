/**
 * Pure planning step of the legacy friends ETL — no database access, so it is
 * unit tested. Input: legacy `user.friends` CSVs + `friend_request` rows.
 * Output: what to insert into `friendships` / `friend_requests`.
 */

export interface LegacyFriendUser {
  id: number;
  /** `user.friends` — comma-separated use_ids (may be NULL, empty or messy). */
  friendsCsv: string | null;
}

export interface LegacyFriendRequest {
  requestedBy: number;
  requestedTo: number;
  /** `friend_request.requested_date` — unix seconds stored as varbinary. */
  requestedDate: string | number | null;
}

export interface PlannedFriendship {
  userLow: number;
  userHigh: number;
}

export interface PlannedRequest {
  requesterId: number;
  recipientId: number;
  createdAt: Date | null;
}

export interface LegacyFriendPlanStats {
  csvEntries: number;
  csvDroppedInvalid: number;
  csvDroppedSelf: number;
  friendships: number;
  oneSidedMadeSymmetric: number;
  requestRows: number;
  requestsDroppedInvalid: number;
  requestsDroppedSelf: number;
  requestsDroppedDuplicate: number;
  requestsDroppedAlreadyFriends: number;
  requestsMutualBecameFriends: number;
  requests: number;
}

export interface LegacyFriendPlan {
  friendships: PlannedFriendship[];
  requests: PlannedRequest[];
  stats: LegacyFriendPlanStats;
}

export const pairKey = (a: number, b: number) => `${Math.min(a, b)}:${Math.max(a, b)}`;

/** Parses a legacy CSV ("12,,  34,abc,12") into unique positive ints ([12, 34]). */
export function parseFriendCsv(csv: string | null | undefined): number[] {
  if (!csv) return [];
  const ids = csv
    .split(',')
    .map((part) => part.trim())
    .filter((part) => /^\d+$/.test(part))
    .map(Number)
    .filter((n) => Number.isSafeInteger(n) && n > 0);
  return [...new Set(ids)];
}

/** Legacy unix-seconds value → Date, or null when unusable. */
export function parseLegacyDate(value: string | number | null | undefined): Date | null {
  if (value === null || value === undefined) return null;
  const seconds = Number(String(value).trim());
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  const date = new Date(seconds * 1000);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Rules:
 * - drop ids that are not in `validUserIds` (dangling or soft-deleted users) and self ids
 * - one row per pair; one-sided CSV friendships become symmetric
 * - pending requests: dedupe per direction (keep the newest), drop when the pair
 *   are already friends; requests in BOTH directions = mutual yes → friendship
 */
export function buildLegacyFriendPlan(
  users: LegacyFriendUser[],
  legacyRequests: LegacyFriendRequest[],
  validUserIds: ReadonlySet<number>,
): LegacyFriendPlan {
  const stats: LegacyFriendPlanStats = {
    csvEntries: 0,
    csvDroppedInvalid: 0,
    csvDroppedSelf: 0,
    friendships: 0,
    oneSidedMadeSymmetric: 0,
    requestRows: legacyRequests.length,
    requestsDroppedInvalid: 0,
    requestsDroppedSelf: 0,
    requestsDroppedDuplicate: 0,
    requestsDroppedAlreadyFriends: 0,
    requestsMutualBecameFriends: 0,
    requests: 0,
  };

  // Directed edges from the CSVs, to detect one-sided entries.
  const directed = new Set<string>();
  const pairs = new Map<string, PlannedFriendship>();
  for (const user of users) {
    if (!validUserIds.has(user.id)) continue;
    for (const friendId of parseFriendCsv(user.friendsCsv)) {
      stats.csvEntries += 1;
      if (friendId === user.id) {
        stats.csvDroppedSelf += 1;
        continue;
      }
      if (!validUserIds.has(friendId)) {
        stats.csvDroppedInvalid += 1;
        continue;
      }
      directed.add(`${user.id}>${friendId}`);
      const key = pairKey(user.id, friendId);
      if (!pairs.has(key)) {
        pairs.set(key, {
          userLow: Math.min(user.id, friendId),
          userHigh: Math.max(user.id, friendId),
        });
      }
    }
  }
  for (const pair of pairs.values()) {
    const both =
      directed.has(`${pair.userLow}>${pair.userHigh}`) &&
      directed.has(`${pair.userHigh}>${pair.userLow}`);
    if (!both) stats.oneSidedMadeSymmetric += 1;
  }

  // Pending requests: newest per direction.
  const byDirection = new Map<string, PlannedRequest>();
  for (const row of legacyRequests) {
    const requesterId = Number(row.requestedBy);
    const recipientId = Number(row.requestedTo);
    if (requesterId === recipientId) {
      stats.requestsDroppedSelf += 1;
      continue;
    }
    if (!validUserIds.has(requesterId) || !validUserIds.has(recipientId)) {
      stats.requestsDroppedInvalid += 1;
      continue;
    }
    const key = `${requesterId}>${recipientId}`;
    const createdAt = parseLegacyDate(row.requestedDate);
    const existing = byDirection.get(key);
    if (existing) {
      stats.requestsDroppedDuplicate += 1;
      if (createdAt && (!existing.createdAt || createdAt > existing.createdAt))
        existing.createdAt = createdAt;
      continue;
    }
    byDirection.set(key, { requesterId, recipientId, createdAt });
  }

  const requests: PlannedRequest[] = [];
  const handledPairs = new Set<string>();
  for (const request of byDirection.values()) {
    const key = pairKey(request.requesterId, request.recipientId);
    if (handledPairs.has(key)) continue;
    if (pairs.has(key)) {
      stats.requestsDroppedAlreadyFriends += 1;
      continue;
    }
    const reverse = byDirection.get(`${request.recipientId}>${request.requesterId}`);
    if (reverse) {
      handledPairs.add(key);
      stats.requestsMutualBecameFriends += 1;
      pairs.set(key, {
        userLow: Math.min(request.requesterId, request.recipientId),
        userHigh: Math.max(request.requesterId, request.recipientId),
      });
      continue;
    }
    requests.push(request);
  }

  const friendships = [...pairs.values()].sort(
    (a, b) => a.userLow - b.userLow || a.userHigh - b.userHigh,
  );
  stats.friendships = friendships.length;
  stats.requests = requests.length;
  return { friendships, requests, stats };
}
