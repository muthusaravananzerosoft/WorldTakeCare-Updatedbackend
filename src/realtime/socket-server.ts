import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import { isOriginAllowed } from '../config/cors.config.js';
import type { ChatParty } from '../entities/chat.types.js';
import { verifyToken, type AuthUser } from '../middleware/auth.middleware.js';
import { relationshipRepository } from '../repositories/relationship.repository.js';
import { callService, type CallService } from '../services/call.service.js';
import { chatService, type ChatService } from '../services/chat.service.js';
import { presenceService, type PresenceService } from '../services/presence.service.js';
import { relationshipService, type RelationshipService } from '../services/relationship.service.js';
import { PRESENCE_EVENTS, SYSTEM_EVENTS } from './events.js';
import { realtimeGateway, userRoom } from './gateway.js';
import { registerCallHandlers } from './handlers/call.handlers.js';
import { registerChatHandlers } from './handlers/chat.handlers.js';
import { registerPresenceHandlers } from './handlers/presence.handlers.js';
import { SocketRateLimiter } from './socket-rate-limiter.js';
import { session, type SocketSession } from './socket-utils.js';

export interface SocketServerDeps {
  verify: (token: string) => Promise<AuthUser>;
  /** Active account's public info, or null (pending/suspended/deleted). */
  loadProfile: (userId: number) => Promise<ChatParty | null>;
  chat: ChatService;
  calls: CallService;
  presence: PresenceService;
  relationships: RelationshipService;
  logger: Pick<Console, 'info' | 'warn' | 'error'>;
}

const defaultDeps: SocketServerDeps = {
  verify: verifyToken,
  loadProfile: (id) => relationshipRepository.findActiveParty(id),
  chat: chatService,
  calls: callService,
  presence: presenceService,
  relationships: relationshipService,
  logger: console,
};

/** Token from `auth: { token }` (browsers/mobile) or an `Authorization: Bearer` header (native clients). */
function extractToken(socket: Socket): string | undefined {
  const fromAuth = (socket.handshake.auth as { token?: unknown } | undefined)?.token;
  if (typeof fromAuth === 'string' && fromAuth.trim())
    return fromAuth.replace(/^Bearer\s+/i, '').trim();
  const header = socket.handshake.headers.authorization;
  if (typeof header === 'string' && header.startsWith('Bearer ')) return header.slice(7).trim();
  return undefined;
}

/**
 * Attaches Socket.io to the existing HTTP server (same port, path /socket.io).
 *
 * Scaling note: this runs on a single instance with in-memory presence and
 * call state. To run several API instances, install `@socket.io/redis-adapter`
 * + `redis`, call `io.adapter(createAdapter(pub, sub))` here, and move
 * presence/call maps to Redis. Rooms (`user:<id>`) already work cross-node.
 */
export function createSocketServer(
  httpServer: HttpServer,
  overrides: Partial<SocketServerDeps> = {},
): Server {
  const deps: SocketServerDeps = { ...defaultDeps, ...overrides };
  const { logger } = deps;

  const io = new Server(httpServer, {
    path: '/socket.io',
    cors: {
      origin: (origin, callback) => callback(null, isOriginAllowed(origin)),
      credentials: true,
    },
    maxHttpBufferSize: 64 * 1024, // largest legit payload is an SDP (~10–30 KB)
    pingInterval: 25_000,
    pingTimeout: 20_000,
    connectionStateRecovery: { maxDisconnectionDuration: 60_000, skipMiddlewares: false },
  });

  // ---- Handshake auth: same JWT verifier as REST + account must be active ----
  io.use(async (socket, next) => {
    const token = extractToken(socket);
    if (!token) return next(new Error('UNAUTHORIZED: token missing'));
    try {
      const user = await deps.verify(token);
      const profile = await deps.loadProfile(user.id);
      if (!profile) return next(new Error('UNAUTHORIZED: account not active'));
      const data: SocketSession = {
        user,
        profile,
        limiter: new SocketRateLimiter(),
        peerIds: [],
        conversationCache: new Map(),
      };
      Object.assign(socket.data as object, data);
      next();
    } catch (error) {
      logger.warn('Socket auth rejected:', error instanceof Error ? error.message : error);
      next(new Error('UNAUTHORIZED: invalid or expired token'));
    }
  });

  io.on('connection', async (socket) => {
    const s = session(socket);
    const userId = s.user.id;
    void socket.join(userRoom(userId));

    // Handlers first so no early client event is dropped.
    registerChatHandlers(socket, { chat: deps.chat, relationships: deps.relationships });
    registerCallHandlers(socket, { calls: deps.calls });
    registerPresenceHandlers(socket, { presence: deps.presence });

    socket.on('disconnect', async () => {
      try {
        await deps.calls.handleDisconnect(userId, socket.id);
      } catch (error) {
        logger.error('Call cleanup failed:', error);
      }
      if (deps.presence.disconnect(userId, socket.id)) {
        let lastSeenAt = new Date().toISOString();
        try {
          lastSeenAt = await deps.presence.recordLastSeen(userId);
        } catch (error) {
          logger.error('Failed to store last seen:', error);
        }
        for (const peerId of s.peerIds) {
          io.to(userRoom(peerId)).emit(PRESENCE_EVENTS.OFFLINE, { userId, lastSeenAt });
        }
      }
    });

    const cameOnline = deps.presence.connect(userId, socket.id);
    try {
      s.peerIds = await deps.relationships.connectedUserIds(userId);
    } catch (error) {
      logger.error('Failed to load connections for presence:', error);
    }
    if (cameOnline) {
      for (const peerId of s.peerIds) {
        io.to(userRoom(peerId)).emit(PRESENCE_EVENTS.ONLINE, { userId });
      }
    }
    socket.emit(SYSTEM_EVENTS.READY, { userId, socketId: socket.id });
  });

  realtimeGateway.attach(io);
  deps.calls.setNotifier(realtimeGateway);
  return io;
}
