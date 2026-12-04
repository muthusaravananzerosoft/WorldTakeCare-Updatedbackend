import type { FriendRequestRecord, FriendUser } from '../../src/entities/friend.types.js';
import type { RealtimeNotifier } from '../../src/entities/realtime.types.js';
import type { FriendRepository, StoredFriend } from '../../src/repositories/friend.repository.js';

export const friendUser = (id: number, overrides: Partial<FriendUser> = {}): FriendUser => ({
  id,
  firstName: `User${id}`,
  lastName: 'Test',
  username: null,
  role: 'member',
  profileImage: null,
  country: null,
  city: null,
  ...overrides,
});

const key = (a: number, b: number) => `${Math.min(a, b)}:${Math.max(a, b)}`;

/** In-memory FriendRepository with the same contract as the MySQL one. */
export function createFakeFriendStore(users: FriendUser[]) {
  const people = new Map(users.map((u) => [u.id, u]));
  const friendships = new Map<string, string>();
  const requests: FriendRequestRecord[] = [];
  const blocks = new Set<string>();
  let nextId = 1;

  const page = <T>(items: T[], p: number, size: number) => ({
    items: items.slice((p - 1) * size, p * size),
    page: p,
    pageSize: size,
    totalItems: items.length,
  });
  const friendIds = (u: number) =>
    [...friendships.keys()].flatMap((k) => {
      const [a, b] = k.split(':').map(Number) as [number, number];
      return a === u ? [b] : b === u ? [a] : [];
    });
  const pending = (a: number, b: number) =>
    requests.find(
      (r) =>
        r.status === 'pending' &&
        ((r.requesterId === a && r.recipientId === b) ||
          (r.requesterId === b && r.recipientId === a)),
    ) ?? null;

  const repo: FriendRepository = {
    async findUser(id) {
      return people.get(id) ?? null;
    },
    async friendsSince(a, b) {
      return friendships.get(key(a, b)) ?? null;
    },
    async friendIds(u) {
      return friendIds(u);
    },
    async findPendingBetween(a, b) {
      return pending(a, b);
    },
    async findLastDeclined(a, b) {
      return (
        requests
          .filter((r) => r.requesterId === a && r.recipientId === b && r.status === 'declined')
          .at(-1) ?? null
      );
    },
    async createRequest(a, b) {
      if (pending(a, b)) return null;
      const r: FriendRequestRecord = {
        id: nextId++,
        requesterId: a,
        recipientId: b,
        status: 'pending',
        createdAt: new Date().toISOString(),
        respondedAt: null,
        seenAt: null,
      };
      requests.push(r);
      return { ...r };
    },
    async acceptRequest(id) {
      const r = requests.find((x) => x.id === id && x.status === 'pending');
      if (!r) return null;
      r.status = 'accepted';
      r.respondedAt = new Date().toISOString();
      const k = key(r.requesterId, r.recipientId);
      if (!friendships.has(k)) friendships.set(k, new Date().toISOString());
      return friendships.get(k)!;
    },
    async closeRequest(id, status) {
      const r = requests.find((x) => x.id === id && x.status === 'pending');
      if (!r) return false;
      r.status = status;
      r.respondedAt = new Date().toISOString();
      return true;
    },
    async removeFriendship(a, b) {
      return friendships.delete(key(a, b));
    },
    async listFriends(u, filters, request) {
      let items: StoredFriend[] = friendIds(u)
        .map((id) => ({ ...people.get(id)!, friendsSince: friendships.get(key(u, id))! }))
        .filter((f) => f.id !== undefined);
      if (filters.q)
        items = items.filter((f) => `${f.firstName} ${f.lastName}`.includes(filters.q!));
      if (filters.onlyIds) items = items.filter((f) => filters.onlyIds!.includes(f.id));
      return page(items, request.page, request.pageSize);
    },
    async listRequests(u, direction, request) {
      const items = requests
        .filter(
          (r) =>
            r.status === 'pending' &&
            (direction === 'incoming' ? r.recipientId : r.requesterId) === u,
        )
        .map((r) => ({
          id: r.id,
          user: people.get(direction === 'incoming' ? r.requesterId : r.recipientId)!,
          createdAt: r.createdAt,
          seen: r.seenAt !== null,
        }));
      return page(items, request.page, request.pageSize);
    },
    async counts(u) {
      const incoming = requests.filter((r) => r.status === 'pending' && r.recipientId === u);
      return {
        friends: friendIds(u).length,
        incomingRequests: incoming.length,
        outgoingRequests: requests.filter((r) => r.status === 'pending' && r.requesterId === u)
          .length,
        unseenRequests: incoming.filter((r) => r.seenAt === null).length,
      };
    },
    async markIncomingSeen(u) {
      let n = 0;
      for (const r of requests) {
        if (r.status === 'pending' && r.recipientId === u && r.seenAt === null) {
          r.seenAt = new Date().toISOString();
          n += 1;
        }
      }
      return n;
    },
    async mutualCount(a, b) {
      const fb = new Set(friendIds(b));
      return friendIds(a).filter((id) => fb.has(id)).length;
    },
    async blockDirection(a, b) {
      if (blocks.has(`${a}>${b}`)) return 'by_me';
      if (blocks.has(`${b}>${a}`)) return 'by_them';
      return 'none';
    },
    async statusesAmong(viewer, ids) {
      const map = new Map<number, 'friends' | 'request_sent' | 'request_received'>();
      for (const id of ids) {
        if (friendships.has(key(viewer, id))) map.set(id, 'friends');
        else {
          const p = pending(viewer, id);
          if (p) map.set(id, p.requesterId === viewer ? 'request_sent' : 'request_received');
        }
      }
      return map;
    },
  };

  const events: { userId: number; event: string; payload: unknown }[] = [];
  const notifier: RealtimeNotifier = {
    toUser: (userId, event, payload) => events.push({ userId, event, payload }),
    toUserExcept: () => undefined,
    toSocket: () => undefined,
  };

  return { repo, notifier, events, requests, friendships, blocks, people };
}
