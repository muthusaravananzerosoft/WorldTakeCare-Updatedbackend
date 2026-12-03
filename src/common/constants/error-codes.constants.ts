/**
 * Machine-readable error codes returned in `error.code`.
 * Clients (web, Android, iOS) should branch on these, never on messages.
 */
export const ERROR_CODES = {
  BAD_REQUEST: 'BAD_REQUEST',
  INVALID_JSON: 'INVALID_JSON',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  UNAUTHORIZED: 'UNAUTHORIZED',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  ACCOUNT_NOT_ACTIVATED: 'ACCOUNT_NOT_ACTIVATED',
  ACCOUNT_SUSPENDED: 'ACCOUNT_SUSPENDED',
  INVALID_TOKEN: 'INVALID_TOKEN',
  FORBIDDEN: 'FORBIDDEN',
  /** Provider denied consent (e.g. user pressed Cancel on the consent screen). */
  OAUTH_DENIED: 'OAUTH_DENIED',
  CORS_NOT_ALLOWED: 'CORS_NOT_ALLOWED',
  NOT_FOUND: 'NOT_FOUND',
  ROUTE_NOT_FOUND: 'ROUTE_NOT_FOUND',
  CONFLICT: 'CONFLICT',
  EMAIL_TAKEN: 'EMAIL_TAKEN',
  PAYLOAD_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
  UNSUPPORTED_FILE_TYPE: 'UNSUPPORTED_FILE_TYPE',
  TOO_MANY_REQUESTS: 'TOO_MANY_REQUESTS',
  /** Chat/call refused: users are not connected (accepted connection) or one blocked the other. */
  CHAT_NOT_ALLOWED: 'CHAT_NOT_ALLOWED',
  /** Call refused: the caller or callee is already in another call. */
  USER_BUSY: 'USER_BUSY',
  /** Call refused: the callee has no open socket (logged as a missed call). */
  USER_OFFLINE: 'USER_OFFLINE',
  /** Friend request refused: the pair are already friends. */
  ALREADY_FRIENDS: 'ALREADY_FRIENDS',
  /** Friend request refused: a pending request already exists between the pair. */
  FRIEND_REQUEST_EXISTS: 'FRIEND_REQUEST_EXISTS',
  /** Friend request refused (block either way, or this account cannot have friends) — neutral on purpose. */
  FRIEND_REQUEST_NOT_ALLOWED: 'FRIEND_REQUEST_NOT_ALLOWED',
  /** Friend request refused: declined less than 24h ago; `details.retryAt` says when to retry. */
  FRIEND_REQUEST_COOLDOWN: 'FRIEND_REQUEST_COOLDOWN',
  /** Post report refused: this user already reported the post. */
  ALREADY_REPORTED: 'ALREADY_REPORTED',
  NOT_IMPLEMENTED: 'NOT_IMPLEMENTED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];
