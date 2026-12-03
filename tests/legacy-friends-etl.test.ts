import { describe, expect, it } from 'vitest';
import {
  buildLegacyFriendPlan,
  parseFriendCsv,
  parseLegacyDate,
} from '../src/scripts/legacy-friends-etl.js';

describe('legacy friends ETL plan', () => {
  it('parses messy CSVs', () => {
    expect(parseFriendCsv(null)).toEqual([]);
    expect(parseFriendCsv('')).toEqual([]);
    expect(parseFriendCsv(',12,, 34 ,abc,12,-5,0')).toEqual([12, 34]);
  });

  it('parses unix-second dates', () => {
    expect(parseLegacyDate('1700000000')?.toISOString()).toBe('2023-11-14T22:13:20.000Z');
    expect(parseLegacyDate('')).toBeNull();
    expect(parseLegacyDate('junk')).toBeNull();
    expect(parseLegacyDate(null)).toBeNull();
  });

  it('dedupes, makes one-sided friendships symmetric and drops dangling/deleted/self ids', () => {
    const valid = new Set([1, 2, 3, 4]);
    const plan = buildLegacyFriendPlan(
      [
        { id: 1, friendsCsv: '2,3,1,99' }, // 1 = self, 99 = dangling
        { id: 2, friendsCsv: '1' }, // symmetric with 1
        { id: 4, friendsCsv: '5' }, // 5 = deleted (not valid)
        { id: 5, friendsCsv: '1' }, // owner deleted → ignored
      ],
      [],
      valid,
    );
    expect(plan.friendships).toEqual([
      { userLow: 1, userHigh: 2 },
      { userLow: 1, userHigh: 3 },
    ]);
    expect(plan.stats).toMatchObject({
      csvDroppedSelf: 1,
      csvDroppedInvalid: 2,
      oneSidedMadeSymmetric: 1,
      friendships: 2,
    });
  });

  it('keeps one pending request per direction and skips pairs that are already friends', () => {
    const valid = new Set([1, 2, 3, 4, 5]);
    const plan = buildLegacyFriendPlan(
      [{ id: 1, friendsCsv: '2' }],
      [
        { requestedBy: 1, requestedTo: 2, requestedDate: '1700000000' }, // already friends
        { requestedBy: 3, requestedTo: 1, requestedDate: '1700000000' },
        { requestedBy: 3, requestedTo: 1, requestedDate: '1700000500' }, // duplicate, newer
        { requestedBy: 4, requestedTo: 4, requestedDate: null }, // self
        { requestedBy: 4, requestedTo: 77, requestedDate: null }, // dangling
        { requestedBy: 4, requestedTo: 5, requestedDate: null }, // mutual …
        { requestedBy: 5, requestedTo: 4, requestedDate: null }, // … → friends
      ],
      valid,
    );
    expect(plan.requests).toEqual([
      { requesterId: 3, recipientId: 1, createdAt: new Date(1700000500 * 1000) },
    ]);
    expect(plan.friendships).toContainEqual({ userLow: 4, userHigh: 5 });
    expect(plan.stats).toMatchObject({
      requestsDroppedAlreadyFriends: 1,
      requestsDroppedDuplicate: 1,
      requestsDroppedSelf: 1,
      requestsDroppedInvalid: 1,
      requestsMutualBecameFriends: 1,
      requests: 1,
    });
  });

  it('is deterministic (same input → same plan)', () => {
    const input = [
      { id: 2, friendsCsv: '1,3' },
      { id: 1, friendsCsv: '3' },
    ];
    const valid = new Set([1, 2, 3]);
    expect(buildLegacyFriendPlan(input, [], valid)).toEqual(
      buildLegacyFriendPlan(input, [], valid),
    );
  });
});
