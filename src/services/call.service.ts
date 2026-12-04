import { randomUUID } from 'node:crypto';
import { ERROR_CODES } from '../common/constants/error-codes.constants.js';
import { HTTP_STATUS } from '../common/constants/http-status.constants.js';
import { AppError } from '../common/errors/app-error.js';
import { env } from '../config/env.config.js';
import type {
  CallEndStatus,
  CallHistoryPage,
  CallType,
  IceServer,
} from '../entities/call.types.js';
import type { ChatParty } from '../entities/chat.types.js';
import type { RealtimeNotifier } from '../entities/realtime.types.js';
import { callLogRepository, type CallLogRepository } from '../repositories/call-log.repository.js';
import { chatRepository, type ChatRepository } from '../repositories/chat.repository.js';
import { chatService, type ChatService } from './chat.service.js';
import { presenceService, type PresenceService } from './presence.service.js';
import { relationshipService, type RelationshipService } from './relationship.service.js';

/** In-memory state of a live call (single instance — see presence.service.ts for scaling). */
interface ActiveCall {
  callId: string;
  conversationId: number;
  caller: ChatParty;
  callee: ChatParty;
  type: CallType;
  state: 'ringing' | 'accepted';
  createdAt: number;
  answeredAt: number | null;
  /** The device that placed the call. */
  callerSocketId: string;
  /** The device that accepted (null while ringing — all callee devices ring). */
  calleeSocketId: string | null;
  timer: NodeJS.Timeout | null;
}

export type SignalEvent = 'webrtc:offer' | 'webrtc:answer' | 'webrtc:ice-candidate';

export interface CallServiceDeps {
  calls: CallLogRepository;
  chatRepo: ChatRepository;
  chat: ChatService;
  relationships: RelationshipService;
  presence: PresenceService;
  /** Set by the socket server at boot; no-op until then. */
  notifier?: RealtimeNotifier;
  ringTimeoutMs?: number;
  logger?: Pick<Console, 'error'>;
}

const noopNotifier: RealtimeNotifier = {
  toUser: () => undefined,
  toUserExcept: () => undefined,
  toSocket: () => undefined,
};

function splitUrls(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((url) => url.trim())
    .filter(Boolean);
}

/** STUN (free, Google) + optional TURN from env — swap TURN providers without code changes. */
export function buildIceServers(
  source: {
    STUN_URLS?: string | undefined;
    TURN_URLS?: string | undefined;
    TURN_USERNAME?: string | undefined;
    TURN_CREDENTIAL?: string | undefined;
  } = env,
): IceServer[] {
  const servers: IceServer[] = [];
  const stun = splitUrls(source.STUN_URLS);
  if (stun.length > 0) servers.push({ urls: stun });
  const turn = splitUrls(source.TURN_URLS);
  if (turn.length > 0) {
    const server: IceServer = { urls: turn };
    if (source.TURN_USERNAME) server.username = source.TURN_USERNAME;
    if (source.TURN_CREDENTIAL) server.credential = source.TURN_CREDENTIAL;
    servers.push(server);
  }
  return servers;
}

/**
 * WebRTC call signaling. The server never carries audio/video — it only rings,
 * tracks call state, relays SDP/ICE between the two bound devices of an active
 * callId, enforces timeouts and writes the call log + chat summary bubble.
 */
export function createCallService(deps: CallServiceDeps) {
  const { calls, chatRepo, chat, relationships, presence } = deps;
  const logger = deps.logger ?? console;
  const ringTimeoutMs = deps.ringTimeoutMs ?? env.CALL_RING_TIMEOUT_SEC * 1000;
  let notifier: RealtimeNotifier = deps.notifier ?? noopNotifier;

  const active = new Map<string, ActiveCall>();
  const userCall = new Map<number, string>();

  const busyError = (message: string, details?: unknown) =>
    new AppError(HTTP_STATUS.CONFLICT, ERROR_CODES.USER_BUSY, message, details);

  const publicCall = (call: ActiveCall) => ({
    callId: call.callId,
    conversationId: call.conversationId,
    type: call.type,
    caller: call.caller,
    callee: call.callee,
  });

  /** Posts the call bubble into the chat and pushes it to both users. */
  const postSummary = async (
    data: {
      callId: string;
      conversationId: number;
      caller: ChatParty;
      callee: ChatParty;
      type: CallType;
    },
    status: CallEndStatus,
    durationSec: number,
  ) => {
    try {
      const message = await chat.postCallMessage({
        conversationId: data.conversationId,
        callerId: data.caller.id,
        callId: data.callId,
        type: data.type,
        status,
        durationSec,
      });
      notifier.toUser(data.caller.id, 'message:new', { message });
      notifier.toUser(data.callee.id, 'message:new', { message });
    } catch (error) {
      logger.error('Failed to post call summary message:', error);
    }
  };

  /** Ends an active call: clears state, persists, notifies both sides. */
  const finish = async (
    call: ActiveCall,
    status: CallEndStatus,
    reason: string,
    specific?: { event: string; toUserId: number },
  ) => {
    if (!active.has(call.callId)) return;
    if (call.timer) clearTimeout(call.timer);
    active.delete(call.callId);
    if (userCall.get(call.caller.id) === call.callId) userCall.delete(call.caller.id);
    if (userCall.get(call.callee.id) === call.callId) userCall.delete(call.callee.id);

    const durationSec =
      status === 'completed' && call.answeredAt
        ? Math.max(0, Math.round((Date.now() - call.answeredAt) / 1000))
        : 0;
    const payload = {
      callId: call.callId,
      conversationId: call.conversationId,
      status,
      reason,
      durationSec,
    };

    if (specific) notifier.toUser(specific.toUserId, specific.event, payload);
    notifier.toUser(call.caller.id, 'call:ended', payload);
    notifier.toUser(call.callee.id, 'call:ended', payload);

    try {
      await calls.finish(call.callId, { status, endReason: reason, durationSec });
    } catch (error) {
      logger.error('Failed to update call log:', error);
    }
    await postSummary(call, status, durationSec);
  };

  /** Logs a call that never rang (callee offline / busy) and posts the missed bubble. */
  const logUnreachable = async (
    data: {
      callId: string;
      conversationId: number;
      caller: ChatParty;
      callee: ChatParty;
      type: CallType;
    },
    status: 'missed' | 'busy',
    reason: string,
  ) => {
    await calls.create({
      callId: data.callId,
      conversationId: data.conversationId,
      callerId: data.caller.id,
      calleeId: data.callee.id,
      type: data.type,
      status,
    });
    await calls
      .finish(data.callId, { status, endReason: reason, durationSec: 0 })
      .catch(() => undefined);
    await postSummary(data, status, 0);
  };

  const requireCall = (callId: string, userId: number): ActiveCall => {
    const call = active.get(callId);
    // Same 404 for "no such call" and "not your call" — never confirm a callId exists.
    if (!call || (call.caller.id !== userId && call.callee.id !== userId)) {
      throw AppError.notFound('Call not found or already ended');
    }
    return call;
  };

  return {
    setNotifier(next: RealtimeNotifier) {
      notifier = next;
    },

    getIceServers() {
      return { iceServers: buildIceServers() };
    },

    isInCall(userId: number) {
      return userCall.has(userId);
    },

    async invite(callerId: number, socketId: string, input: { toUserId: number; type: CallType }) {
      const callee = await relationships.assertCanInteract(callerId, input.toUserId);
      const callerParty = await relationships.assertCanInteract(input.toUserId, callerId);
      if (userCall.has(callerId)) throw busyError('You are already in a call');

      const conversationId = await chatRepo.getOrCreateDirect(callerId, input.toUserId);
      const base = {
        callId: randomUUID(),
        conversationId,
        caller: callerParty,
        callee,
        type: input.type,
      };

      if (!presence.isOnline(input.toUserId)) {
        await logUnreachable(base, 'missed', 'offline');
        throw new AppError(
          HTTP_STATUS.CONFLICT,
          ERROR_CODES.USER_OFFLINE,
          'User is offline — logged as a missed call',
          {
            callId: base.callId,
          },
        );
      }
      if (userCall.has(input.toUserId)) {
        await logUnreachable(base, 'busy', 'busy');
        throw busyError('User is on another call', { callId: base.callId });
      }

      await calls.create({
        callId: base.callId,
        conversationId,
        callerId,
        calleeId: input.toUserId,
        type: input.type,
        status: 'ringing',
      });

      const call: ActiveCall = {
        ...base,
        state: 'ringing',
        createdAt: Date.now(),
        answeredAt: null,
        callerSocketId: socketId,
        calleeSocketId: null,
        timer: null,
      };
      call.timer = setTimeout(() => {
        const current = active.get(call.callId);
        if (current && current.state === 'ringing') {
          void finish(current, 'missed', 'timeout', {
            event: 'call:timeout',
            toUserId: call.caller.id,
          });
          notifier.toUser(call.callee.id, 'call:timeout', { callId: call.callId, conversationId });
        }
      }, ringTimeoutMs);
      call.timer.unref?.();

      active.set(call.callId, call);
      userCall.set(callerId, call.callId);
      userCall.set(input.toUserId, call.callId);

      notifier.toUser(input.toUserId, 'call:incoming', publicCall(call));
      // Caller's other devices learn a call is in progress.
      notifier.toUserExcept(callerId, socketId, 'call:outgoing', publicCall(call));
      return {
        ...publicCall(call),
        ringTimeoutSec: Math.round(ringTimeoutMs / 1000),
        ...this.getIceServers(),
      };
    },

    /** Callee device confirms it is ringing → caller shows "Ringing…". */
    ringing(userId: number, callId: string) {
      const call = requireCall(callId, userId);
      if (call.callee.id !== userId || call.state !== 'ringing')
        throw AppError.conflict('Call is not ringing');
      notifier.toUser(call.caller.id, 'call:ringing', { callId });
      return { callId };
    },

    async accept(userId: number, socketId: string, callId: string) {
      const call = requireCall(callId, userId);
      if (call.callee.id !== userId) throw AppError.forbidden('Only the callee can accept');
      if (call.state !== 'ringing') throw AppError.conflict('Call was already answered');
      call.state = 'accepted';
      call.answeredAt = Date.now();
      call.calleeSocketId = socketId;
      if (call.timer) clearTimeout(call.timer);
      call.timer = null;
      await calls
        .markAnswered(callId)
        .catch((error: unknown) => logger.error('Failed to mark call answered:', error));
      notifier.toSocket(call.callerSocketId, 'call:accepted', { callId, type: call.type });
      notifier.toUserExcept(userId, socketId, 'call:answered-elsewhere', { callId });
      return { ...publicCall(call), ...this.getIceServers() };
    },

    async reject(userId: number, callId: string) {
      const call = requireCall(callId, userId);
      if (call.callee.id !== userId || call.state !== 'ringing')
        throw AppError.conflict('Call cannot be rejected');
      await finish(call, 'rejected', 'rejected', {
        event: 'call:rejected',
        toUserId: call.caller.id,
      });
      return { callId, status: 'rejected' as const };
    },

    async cancel(userId: number, callId: string) {
      const call = requireCall(callId, userId);
      if (call.caller.id !== userId || call.state !== 'ringing')
        throw AppError.conflict('Call cannot be cancelled');
      await finish(call, 'cancelled', 'cancelled', {
        event: 'call:cancelled',
        toUserId: call.callee.id,
      });
      return { callId, status: 'cancelled' as const };
    },

    /** Callee is busy elsewhere (e.g. a phone call) and declines automatically. */
    async busy(userId: number, callId: string) {
      const call = requireCall(callId, userId);
      if (call.callee.id !== userId || call.state !== 'ringing')
        throw AppError.conflict('Call is not ringing');
      await finish(call, 'busy', 'busy', { event: 'call:busy', toUserId: call.caller.id });
      return { callId, status: 'busy' as const };
    },

    async end(userId: number, callId: string) {
      const call = requireCall(callId, userId);
      if (call.state === 'ringing') {
        return call.caller.id === userId
          ? this.cancel(userId, callId)
          : this.reject(userId, callId);
      }
      const otherId = call.caller.id === userId ? call.callee.id : call.caller.id;
      await finish(call, 'completed', 'hangup', { event: 'call:hangup', toUserId: otherId });
      return { callId, status: 'completed' as const };
    },

    /** Relays SDP/ICE only between the two bound devices of an accepted call. */
    relay(
      userId: number,
      socketId: string,
      event: SignalEvent,
      payload: { callId: string } & Record<string, unknown>,
    ) {
      const call = requireCall(payload.callId, userId);
      if (call.state !== 'accepted') throw AppError.conflict('Call is not connected yet');
      const fromCaller = call.caller.id === userId;
      const ownSocket = fromCaller ? call.callerSocketId : call.calleeSocketId;
      if (ownSocket !== socketId) throw AppError.forbidden('This device is not part of the call');
      const target = fromCaller ? call.calleeSocketId : call.callerSocketId;
      if (!target) throw AppError.conflict('Peer not ready');
      notifier.toSocket(target, event, { ...payload, fromUserId: userId });
      return { callId: payload.callId };
    },

    /** A device closed: end calls it was bound to (caller device or accepted callee device). */
    async handleDisconnect(userId: number, socketId: string) {
      const callId = userCall.get(userId);
      if (!callId) return;
      const call = active.get(callId);
      if (!call) return;
      if (
        call.state === 'ringing' &&
        call.caller.id === userId &&
        call.callerSocketId === socketId
      ) {
        await finish(call, 'cancelled', 'disconnected', {
          event: 'call:cancelled',
          toUserId: call.callee.id,
        });
      } else if (
        call.state === 'accepted' &&
        ((call.caller.id === userId && call.callerSocketId === socketId) ||
          (call.callee.id === userId && call.calleeSocketId === socketId))
      ) {
        const otherId = call.caller.id === userId ? call.callee.id : call.caller.id;
        await finish(call, 'completed', 'disconnected', {
          event: 'call:hangup',
          toUserId: otherId,
        });
      }
    },

    async history(
      userId: number,
      before: number | undefined,
      limit: number,
    ): Promise<CallHistoryPage> {
      const rows = await calls.historyForUser(userId, before ?? null, limit + 1);
      const hasMore = rows.length > limit;
      const page = rows.slice(0, limit);
      return { calls: page, nextCursor: hasMore ? (page[page.length - 1]?.id ?? null) : null };
    },

    /** Test/shutdown helper: clears timers. */
    shutdown() {
      for (const call of active.values()) if (call.timer) clearTimeout(call.timer);
      active.clear();
      userCall.clear();
    },
  };
}

export type CallService = ReturnType<typeof createCallService>;

export const callService = createCallService({
  calls: callLogRepository,
  chatRepo: chatRepository,
  chat: chatService,
  relationships: relationshipService,
  presence: presenceService,
});
