import type { Socket } from 'socket.io';
import type { ZodType, z } from 'zod';
import { ERROR_CODES } from '../common/constants/error-codes.constants.js';
import { AppError } from '../common/errors/app-error.js';
import type { ChatParty } from '../entities/chat.types.js';
import type { AuthUser } from '../middleware/auth.middleware.js';
import type { RateBucket, SocketRateLimiter } from './socket-rate-limiter.js';

/** What the handshake stores on `socket.data`. */
export interface SocketSession {
  user: AuthUser;
  profile: ChatParty;
  limiter: SocketRateLimiter;
  /** Users with an accepted connection — presence fan-out targets. */
  peerIds: number[];
  /** conversationId → other user id, verified recently (cheap typing checks). */
  conversationCache: Map<number, { otherUserId: number; expiresAt: number }>;
}

export type AckResponse =
  | { ok: true; data: unknown }
  | { ok: false; error: { code: string; message: string; details?: unknown } };

export function session(socket: Socket): SocketSession {
  return socket.data as SocketSession;
}

function toAckError(error: unknown, logger: Pick<Console, 'error'>): AckResponse {
  if (error instanceof AppError) {
    return {
      ok: false,
      error:
        error.details === undefined
          ? { code: error.code, message: error.message }
          : { code: error.code, message: error.message, details: error.details },
    };
  }
  logger.error('Socket handler error:', error);
  return {
    ok: false,
    error: { code: ERROR_CODES.INTERNAL_ERROR, message: 'Something went wrong' },
  };
}

/**
 * Registers a client → server event with: auth check, per-socket rate limit,
 * Zod validation and a uniform `{ ok, data | error }` ack. Handlers never see
 * unvalidated input and identity always comes from the handshake.
 */
export function bindEvent<S extends ZodType>(
  socket: Socket,
  event: string,
  options: { schema: S; bucket: RateBucket; logger?: Pick<Console, 'error'> },
  handler: (data: z.output<S>, ctx: { socket: Socket; session: SocketSession }) => unknown,
): void {
  const logger = options.logger ?? console;
  socket.on(event, async (...args: unknown[]) => {
    const last = args[args.length - 1];
    const ack = typeof last === 'function' ? (last as (response: AckResponse) => void) : undefined;
    const payload = args.length > 0 && typeof args[0] !== 'function' ? args[0] : undefined;
    const reply = (response: AckResponse) => {
      if (ack) ack(response);
    };

    const s = session(socket);
    if (!s?.user) {
      reply({
        ok: false,
        error: { code: ERROR_CODES.UNAUTHORIZED, message: 'Authentication required' },
      });
      return;
    }
    if (!s.limiter.consume(options.bucket)) {
      reply({
        ok: false,
        error: { code: ERROR_CODES.TOO_MANY_REQUESTS, message: 'Too many events, slow down' },
      });
      return;
    }
    const parsed = options.schema.safeParse(payload ?? {});
    if (!parsed.success) {
      reply({
        ok: false,
        error: {
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Validation failed',
          details: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        },
      });
      return;
    }
    try {
      const data = await handler(parsed.data, { socket, session: s });
      reply({ ok: true, data: data ?? null });
    } catch (error) {
      reply(toAckError(error, logger));
    }
  });
}
