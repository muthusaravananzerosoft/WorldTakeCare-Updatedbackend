import { describe, expect, it } from 'vitest';
import type { CreateNotificationInput } from '../src/entities/notification.types.js';
import { FRIEND_EVENTS } from '../src/realtime/events.js';
import { createFriendService } from '../src/services/friend.service.js';
import { createFakeFriendStore, friendUser } from './helpers/friend-fakes.js';

const A = { id: 1, role: 'member' as const };
const B = { id: 2, role: 'member' as const };
const G = { id: 3, role: 'guide' as const };

function setup(options: { online?: number[]; now?: Date } = {}) {
  const store = createFakeFriendStore([
    friendUser(1),
    friendUser(2),
    friendUser(3, { role: 'guide' }),
    friendUser(4),
  ]);
  const online = new Set(options.online ?? []);
  let clock = options.now ?? new Date('2026-12-02T10:00:00.000Z');
  const notices: CreateNotificationInput[] = [];
  const service = createFriendService({
    friends: store.repo,
    notifier: store.notifier,
    isOnline: (id) => online.has(id),
    now: () => clock,
    onNotice: async (input) => {
      notices.push(input);
    },
  });
  return { store, service, notices, setClock: (d: Date) => (clock = d) };
}

describe('friend service — requests', () => {
  it('sends a request, notifies the recipient and updates counts', async () => {
    const { store, service, notices } = setup();
    const result = await service.sendRequest(A, 2);
    expect(result.status).toBe('request_sent');
    expect(result.request?.user.id).toBe(2);
    expect(store.events.some((e) => e.userId === 2 && e.event === FRIEND_EVENTS.REQUEST)).toBe(
      true,
    );
    expect(store.events.some((e) => e.userId === 2 && e.event === FRIEND_EVENTS.COUNTS)).toBe(true);
    expect(await service.counts(2)).toMatchObject({ incomingRequests: 1, unseenRequests: 1 });
    expect(notices).toEqual([
      expect.objectContaining({ userId: 2, kind: 'friend_request', entityId: result.request?.id }),
    ]);
  });

  it('members and guides can befriend each other', async () => {
    const { service } = setup();
    await service.sendRequest(G, 1);
    const accepted = await service.accept(1, 3);
    expect(accepted.status).toBe('friends');
    expect(accepted.friend.role).toBe('guide');
  });

  it('rejects self requests (400), unknown users (404) and admins (403)', async () => {
    const { service } = setup();
    await expect(service.sendRequest(A, 1)).rejects.toMatchObject({ statusCode: 400 });
    await expect(service.sendRequest(A, 99)).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.sendRequest({ id: 4, role: 'admin' }, 1)).rejects.toMatchObject({
      statusCode: 403,
      code: 'FRIEND_REQUEST_NOT_ALLOWED',
    });
  });

  it('409 on duplicate pending request and on existing friendship', async () => {
    const { service } = setup();
    await service.sendRequest(A, 2);
    await expect(service.sendRequest(A, 2)).rejects.toMatchObject({
      statusCode: 409,
      code: 'FRIEND_REQUEST_EXISTS',
    });
    await service.accept(2, 1);
    await expect(service.sendRequest(A, 2)).rejects.toMatchObject({
      statusCode: 409,
      code: 'ALREADY_FRIENDS',
    });
  });

  it('a reverse pending request auto-accepts', async () => {
    const { store, service } = setup();
    await service.sendRequest(A, 2);
    const result = await service.sendRequest(B, 1);
    expect(result).toMatchObject({ status: 'friends', autoAccepted: true });
    expect(store.friendships.size).toBe(1);
    expect(store.events.some((e) => e.userId === 1 && e.event === FRIEND_EVENTS.ACCEPTED)).toBe(
      true,
    );
  });

  it('a block either way gives a neutral 403', async () => {
    const { store, service } = setup();
    store.blocks.add('2>1');
    await expect(service.sendRequest(A, 2)).rejects.toMatchObject({
      statusCode: 403,
      code: 'FRIEND_REQUEST_NOT_ALLOWED',
    });
    store.blocks.clear();
    store.blocks.add('1>2');
    await expect(service.sendRequest(A, 2)).rejects.toMatchObject({ statusCode: 403 });
  });

  it('enforces a 24h cooldown after a decline', async () => {
    const { store, service, setClock } = setup();
    await service.sendRequest(A, 2);
    await service.decline(2, 1);
    const declinedAt = new Date(store.requests[0]!.respondedAt!);
    setClock(new Date(declinedAt.getTime() + 60 * 60 * 1000));
    await expect(service.sendRequest(A, 2)).rejects.toMatchObject({
      statusCode: 429,
      code: 'FRIEND_REQUEST_COOLDOWN',
    });
    setClock(new Date(declinedAt.getTime() + 25 * 60 * 60 * 1000));
    await expect(service.sendRequest(A, 2)).resolves.toMatchObject({ status: 'request_sent' });
  });

  it('the declined user can still send a request the other way', async () => {
    const { service } = setup();
    await service.sendRequest(A, 2);
    await service.decline(2, 1);
    await expect(service.sendRequest(B, 1)).resolves.toMatchObject({ status: 'request_sent' });
  });
});

describe('friend service — responding', () => {
  it('only the recipient can accept or decline', async () => {
    const { service } = setup();
    await service.sendRequest(A, 2);
    await expect(service.accept(1, 2)).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.decline(1, 2)).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.accept(3, 1)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('only the sender can cancel', async () => {
    const { store, service } = setup();
    await service.sendRequest(A, 2);
    await expect(service.cancel(2, 1)).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.cancel(1, 2)).resolves.toMatchObject({ status: 'none' });
    expect(store.requests[0]!.status).toBe('cancelled');
    expect(store.events.some((e) => e.userId === 2 && e.event === FRIEND_EVENTS.CANCELLED)).toBe(
      true,
    );
  });

  it('accepting twice is a 404 (no longer pending)', async () => {
    const { service, notices } = setup();
    await service.sendRequest(A, 2);
    await service.accept(2, 1);
    expect(notices.some((n) => n.userId === 1 && n.kind === 'friend_accepted')).toBe(true);
    await expect(service.accept(2, 1)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('decline notifies the sender and leaves no friendship', async () => {
    const { store, service, notices } = setup();
    await service.sendRequest(A, 2);
    await service.decline(2, 1);
    expect(store.friendships.size).toBe(0);
    expect(store.events.some((e) => e.userId === 1 && e.event === FRIEND_EVENTS.DECLINED)).toBe(
      true,
    );
    expect(notices.some((n) => n.userId === 1 && n.kind === 'friend_declined')).toBe(true);
  });
});

describe('friend service — friendships', () => {
  it('unfriend is both-sided and idempotent', async () => {
    const { store, service } = setup();
    await service.sendRequest(A, 2);
    await service.accept(2, 1);
    await expect(service.unfriend(2, 1)).resolves.toEqual({ status: 'none', removed: true });
    expect((await service.status(1, 2)).status).toBe('none');
    await expect(service.unfriend(2, 1)).resolves.toEqual({ status: 'none', removed: false });
    expect(store.events.some((e) => e.userId === 1 && e.event === FRIEND_EVENTS.REMOVED)).toBe(
      true,
    );
    await expect(service.unfriend(1, 1)).rejects.toMatchObject({ statusCode: 400 });
  });

  it('status covers every state', async () => {
    const { store, service } = setup();
    expect((await service.status(1, 1)).status).toBe('self');
    expect((await service.status(1, 2)).status).toBe('none');
    await service.sendRequest(A, 2);
    expect((await service.status(1, 2)).status).toBe('request_sent');
    expect(await service.status(2, 1)).toMatchObject({ status: 'request_received', requestId: 1 });
    await service.accept(2, 1);
    expect((await service.status(1, 2)).status).toBe('friends');
    store.blocks.add('1>3');
    expect((await service.status(1, 3)).status).toBe('blocked');
    expect((await service.status(3, 1)).status).toBe('unavailable');
    await expect(service.status(1, 99)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('lists friends with live online flags and the online filter', async () => {
    const { service } = setup({ online: [3] });
    await service.sendRequest(A, 2);
    await service.accept(2, 1);
    await service.sendRequest(G, 1);
    await service.accept(1, 3);
    const all = await service.list(1, { page: 1, limit: 20 });
    expect(all.total).toBe(2);
    expect(all.friends.find((f) => f.id === 3)?.online).toBe(true);
    const online = await service.list(1, { online: true, page: 1, limit: 20 });
    expect(online.friends.map((f) => f.id)).toEqual([3]);
    const offline = await service.list(1, { online: false, page: 1, limit: 20 });
    expect(offline.friends.map((f) => f.id)).toEqual([2]);
    expect(offline.totalPages).toBe(1);
  });

  it('counts mutual friends', async () => {
    const { service } = setup();
    for (const other of [2, 3]) {
      await service.sendRequest({ id: 4, role: 'member' }, other);
      await service.accept(other, 4);
    }
    await service.sendRequest(A, 4);
    await service.accept(4, 1);
    await service.sendRequest(A, 2);
    await service.accept(2, 1);
    expect((await service.mutual(1, 4)).mutualFriends).toBe(1);
    expect((await service.status(2, 1)).mutualFriends).toBe(1);
  });

  it('incoming/outgoing lists and mark seen', async () => {
    const { service } = setup();
    await service.sendRequest(A, 2);
    await service.sendRequest(G, 2);
    const incoming = await service.requests(2, 'incoming', 1, 20);
    expect(incoming.requests).toHaveLength(2);
    expect((await service.requests(1, 'outgoing', 1, 20)).requests[0]?.user.id).toBe(2);
    await expect(service.markRequestsSeen(2)).resolves.toEqual({ updated: 2 });
    expect((await service.counts(2)).unseenRequests).toBe(0);
  });

  it('card statuses are empty for guests', async () => {
    const { service } = setup();
    await service.sendRequest(A, 2);
    expect((await service.cardStatuses(undefined, [2])).size).toBe(0);
    expect((await service.cardStatuses(1, [2, 3])).get(2)).toBe('request_sent');
    expect((await service.cardStatuses(2, [1])).get(1)).toBe('request_received');
  });
});
