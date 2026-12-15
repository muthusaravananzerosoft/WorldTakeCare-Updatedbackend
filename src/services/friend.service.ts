import { USER_ROLES } from '../common/constants/auth.constants.js';
import { ERROR_CODES } from '../common/constants/error-codes.constants.js';
import { HTTP_STATUS } from '../common/constants/http-status.constants.js';
import { AppError } from '../common/errors/app-error.js';
import type {
  CardFriendStatus,
  FriendCounts,
  FriendRequestDirection,
  FriendStatus,
  FriendUser,
} from '../entities/friend.types.js';
import type { CreateNotificationInput } from '../entities/notification.types.js';
import type { RealtimeNotifier } from '../entities/realtime.types.js';
import type { AuthUser } from '../middleware/auth.middleware.js';
import { FRIEND_EVENTS } from '../realtime/events.js';
import { realtimeGateway } from '../realtime/gateway.js';
import { friendRepository, type FriendRepository } from '../repositories/friend.repository.js';
import { notificationService, partyLabel } from './notification.service.js';
import { presenceService } from './presence.service.js';

/** A declined sender must wait this long before asking the same person again. */
export const FRIEND_REQUEST_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export interface FriendServiceDeps {
  friends: FriendRepository;
  notifier: RealtimeNotifier;
  isOnline: (userId: number) => boolean;
  now?: () => Date;
  cooldownMs?: number;
  /** Persist + push a bell notice. Omitted in unit tests. */
  onNotice?: (input: CreateNotificationInput) => Promise<unknown>;
}

export interface FriendListQuery {
  q?: string | undefined;
  online?: boolean | undefined;
  page: number;
  limit: number;
}

const NOT_ALLOWED_MESSAGE = 'You cannot send a friend request to this user';

const pageMeta = (page: number, limit: number, total: number) => ({
  page,
  limit,
  total,
  totalPages: Math.ceil(total / limit),
});

/**
 * Friends — requests (send / accept / decline / cancel), symmetric
 * friendships, counts and realtime pushes. Identity always comes from the
 * caller (req.user); the other user is the `:userId` path param.
 */
export function createFriendService(deps: FriendServiceDeps) {
  const { friends, notifier, isOnline } = deps;
  const now = deps.now ?? (() => new Date());
  const cooldownMs = deps.cooldownMs ?? FRIEND_REQUEST_COOLDOWN_MS;
  const onNotice = deps.onNotice;

  const notice = (input: CreateNotificationInput) => {
    void onNotice?.(input)?.catch(() => {
      // Bell write is best effort.
    });
  };

  const requireUser = async (userId: number): Promise<FriendUser> => {
    const user = await friends.findUser(userId);
    if (!user) throw AppError.notFound('User not found');
    return user;
  };

  const forbidden = () =>
    new AppError(
      HTTP_STATUS.FORBIDDEN,
      ERROR_CODES.FRIEND_REQUEST_NOT_ALLOWED,
      NOT_ALLOWED_MESSAGE,
    );

  /** Pushes fresh badge counts to every open device of the user; never fails the request. */
  const pushCounts = async (...userIds: number[]) => {
    await Promise.all(
      userIds.map(async (userId) => {
        try {
          notifier.toUser(userId, FRIEND_EVENTS.COUNTS, await friends.counts(userId));
        } catch {
          // Realtime is best effort — REST state is already committed.
        }
      }),
    );
  };

  /** Shared accept path (explicit accept and reverse-request auto-accept). */
  const acceptPending = async (requestId: number, me: FriendUser, requester: FriendUser) => {
    const friendsSince = await friends.acceptRequest(requestId);
    if (!friendsSince) throw AppError.conflict('This friend request was already answered');
    notifier.toUser(requester.id, FRIEND_EVENTS.ACCEPTED, {
      requestId,
      friend: { ...me, online: isOnline(me.id), friendsSince },
    });
    notifier.toUser(me.id, FRIEND_EVENTS.ACCEPTED, {
      requestId,
      friend: { ...requester, online: isOnline(requester.id), friendsSince },
    });
    notice({
      userId: requester.id,
      actorId: me.id,
      kind: 'friend_accepted',
      title: 'Friend request accepted',
      body: `${partyLabel(me)} is now your friend`,
      href: `/member/?id=${me.id}`,
      entityType: 'friend_request',
      entityId: requestId,
    });
    await pushCounts(me.id, requester.id);
    return {
      status: 'friends' as const,
      friend: { ...requester, online: isOnline(requester.id), friendsSince },
    };
  };

  const service = {
    async sendRequest(requester: AuthUser, targetId: number) {
      if (requester.id === targetId) {
        throw AppError.badRequest('You cannot send a friend request to yourself');
      }
      if (requester.role === USER_ROLES.ADMIN) throw forbidden();
      const me = await friends.findUser(requester.id);
      if (!me) throw forbidden();
      const target = await requireUser(targetId);

      if ((await friends.blockDirection(requester.id, targetId)) !== 'none') throw forbidden();
      if (await friends.friendsSince(requester.id, targetId)) {
        throw new AppError(
          HTTP_STATUS.CONFLICT,
          ERROR_CODES.ALREADY_FRIENDS,
          'You are already friends',
        );
      }

      const pending = await friends.findPendingBetween(requester.id, targetId);
      if (pending && pending.requesterId === requester.id) {
        throw new AppError(
          HTTP_STATUS.CONFLICT,
          ERROR_CODES.FRIEND_REQUEST_EXISTS,
          'You already sent a friend request to this user',
        );
      }
      if (pending) {
        // They already asked me → sending back means yes.
        const accepted = await acceptPending(pending.id, me, target);
        return { ...accepted, autoAccepted: true, request: null };
      }

      const declined = await friends.findLastDeclined(requester.id, targetId);
      if (declined?.respondedAt) {
        const retryAt = new Date(new Date(declined.respondedAt).getTime() + cooldownMs);
        if (retryAt > now()) {
          throw new AppError(
            HTTP_STATUS.TOO_MANY_REQUESTS,
            ERROR_CODES.FRIEND_REQUEST_COOLDOWN,
            'Please wait before sending another friend request to this user',
            { retryAt: retryAt.toISOString() },
          );
        }
      }

      const created = await friends.createRequest(requester.id, targetId);
      if (!created) {
        // Lost a race with a concurrent request for the same pair.
        throw new AppError(
          HTTP_STATUS.CONFLICT,
          ERROR_CODES.FRIEND_REQUEST_EXISTS,
          'A friend request between you already exists',
        );
      }
      notifier.toUser(targetId, FRIEND_EVENTS.REQUEST, {
        request: { id: created.id, user: me, createdAt: created.createdAt, seen: false },
      });
      notice({
        userId: targetId,
        actorId: me.id,
        kind: 'friend_request',
        title: 'New friend request',
        body: `${partyLabel(me)} wants to connect with you`,
        href: '/friends/#incoming',
        entityType: 'friend_request',
        entityId: created.id,
      });
      await pushCounts(targetId, requester.id);
      return {
        status: 'request_sent' as const,
        autoAccepted: false,
        request: { id: created.id, user: target, createdAt: created.createdAt, seen: false },
        friend: null,
      };
    },

    /** Only the recipient can accept a request from `fromUserId`. */
    async accept(userId: number, fromUserId: number) {
      const pending = await friends.findPendingBetween(userId, fromUserId);
      if (!pending || pending.recipientId !== userId) {
        throw AppError.notFound('Friend request not found');
      }
      const [me, requester] = await Promise.all([
        friends.findUser(userId),
        friends.findUser(fromUserId),
      ]);
      if (!me || !requester) throw AppError.notFound('Friend request not found');
      if ((await friends.blockDirection(userId, fromUserId)) !== 'none') {
        throw AppError.notFound('Friend request not found');
      }
      return acceptPending(pending.id, me, requester);
    },

    async decline(userId: number, fromUserId: number) {
      const pending = await friends.findPendingBetween(userId, fromUserId);
      if (!pending || pending.recipientId !== userId) {
        throw AppError.notFound('Friend request not found');
      }
      if (!(await friends.closeRequest(pending.id, 'declined'))) {
        throw AppError.conflict('This friend request was already answered');
      }
      notifier.toUser(fromUserId, FRIEND_EVENTS.DECLINED, { requestId: pending.id, userId });
      notifier.toUser(userId, FRIEND_EVENTS.DECLINED, {
        requestId: pending.id,
        userId: fromUserId,
      });
      const actor = await friends.findUser(userId);
      notice({
        userId: fromUserId,
        actorId: userId,
        kind: 'friend_declined',
        title: 'Friend request declined',
        body: `${partyLabel(actor)} declined your friend request`,
        href: '/friends/',
        entityType: 'friend_request',
        entityId: pending.id,
      });
      await pushCounts(userId, fromUserId);
      return { status: 'none' as const, requestId: pending.id };
    },

    /** Only the sender can cancel their own pending request. */
    async cancel(userId: number, toUserId: number) {
      const pending = await friends.findPendingBetween(userId, toUserId);
      if (!pending || pending.requesterId !== userId) {
        throw AppError.notFound('Friend request not found');
      }
      if (!(await friends.closeRequest(pending.id, 'cancelled'))) {
        throw AppError.conflict('This friend request was already answered');
      }
      notifier.toUser(toUserId, FRIEND_EVENTS.CANCELLED, { requestId: pending.id, userId });
      notifier.toUser(userId, FRIEND_EVENTS.CANCELLED, { requestId: pending.id, userId: toUserId });
      await pushCounts(userId, toUserId);
      return { status: 'none' as const, requestId: pending.id };
    },

    /** Both-sided and idempotent. */
    async unfriend(userId: number, otherUserId: number) {
      if (userId === otherUserId) throw AppError.badRequest('You cannot unfriend yourself');
      const removed = await friends.removeFriendship(userId, otherUserId);
      if (removed) {
        notifier.toUser(otherUserId, FRIEND_EVENTS.REMOVED, { userId });
        notifier.toUser(userId, FRIEND_EVENTS.REMOVED, { userId: otherUserId });
        await pushCounts(userId, otherUserId);
      }
      return { status: 'none' as const, removed };
    },

    /** Called after POST /chat/blocks — the repository already removed friendship + requests. */
    async afterBlock(blockerId: number, blockedId: number) {
      notifier.toUser(blockerId, FRIEND_EVENTS.REMOVED, { userId: blockedId });
      await pushCounts(blockerId);
    },

    async status(userId: number, otherUserId: number) {
      if (userId === otherUserId) {
        return {
          userId: otherUserId,
          status: 'self' as FriendStatus,
          requestId: null,
          friendsSince: null,
          mutualFriends: 0,
        };
      }
      await requireUser(otherUserId);
      const block = await friends.blockDirection(userId, otherUserId);
      if (block !== 'none') {
        return {
          userId: otherUserId,
          status: (block === 'by_me' ? 'blocked' : 'unavailable') as FriendStatus,
          requestId: null,
          friendsSince: null,
          mutualFriends: 0,
        };
      }
      const [friendsSince, pending, mutualFriends] = await Promise.all([
        friends.friendsSince(userId, otherUserId),
        friends.findPendingBetween(userId, otherUserId),
        friends.mutualCount(userId, otherUserId),
      ]);
      let status: FriendStatus = 'none';
      if (friendsSince) status = 'friends';
      else if (pending)
        status = pending.requesterId === userId ? 'request_sent' : 'request_received';
      return {
        userId: otherUserId,
        status,
        requestId: !friendsSince && pending ? pending.id : null,
        friendsSince,
        mutualFriends,
      };
    },

    async list(userId: number, query: FriendListQuery) {
      let onlyIds: number[] | undefined;
      if (query.online !== undefined) {
        const ids = await friends.friendIds(userId);
        onlyIds = ids.filter((id) => isOnline(id) === query.online);
      }
      const page = await friends.listFriends(
        userId,
        { q: query.q, onlyIds },
        { page: query.page, pageSize: query.limit },
      );
      const items = page.items.map((f) => ({ ...f, online: isOnline(f.id) }));
      return { friends: items, ...pageMeta(query.page, query.limit, page.totalItems) };
    },

    async requests(userId: number, direction: FriendRequestDirection, page: number, limit: number) {
      const result = await friends.listRequests(userId, direction, { page, pageSize: limit });
      return { requests: result.items, ...pageMeta(page, limit, result.totalItems) };
    },

    counts(userId: number): Promise<FriendCounts> {
      return friends.counts(userId);
    },

    async markRequestsSeen(userId: number) {
      const updated = await friends.markIncomingSeen(userId);
      if (updated > 0) await pushCounts(userId);
      return { updated };
    },

    async mutual(userId: number, otherUserId: number) {
      if (userId === otherUserId) return { userId: otherUserId, mutualFriends: 0 };
      await requireUser(otherUserId);
      return { userId: otherUserId, mutualFriends: await friends.mutualCount(userId, otherUserId) };
    },

    /** Friend status for cards (discovery, public profile). Empty map for guests. */
    async cardStatuses(
      viewerId: number | undefined,
      ids: number[],
    ): Promise<Map<number, CardFriendStatus>> {
      if (!viewerId || ids.length === 0) return new Map();
      return friends.statusesAmong(viewerId, ids);
    },
  };
  return service;
}

export type FriendService = ReturnType<typeof createFriendService>;

export const friendService = createFriendService({
  friends: friendRepository,
  notifier: realtimeGateway,
  isOnline: (userId) => presenceService.isOnline(userId),
  onNotice: (input) => notificationService.createAndPush(input),
});
