/**
 * Fixed-window counters per socket per bucket. In-memory and per-connection,
 * so a misbehaving client is throttled without affecting anyone else.
 */
export const SOCKET_RATE_LIMITS = {
  message: { max: 20, windowMs: 10_000 },
  receipt: { max: 120, windowMs: 10_000 },
  typing: { max: 40, windowMs: 10_000 },
  callControl: { max: 30, windowMs: 60_000 },
  callInvite: { max: 6, windowMs: 60_000 },
  signal: { max: 300, windowMs: 10_000 },
  query: { max: 30, windowMs: 10_000 },
} as const;

export type RateBucket = keyof typeof SOCKET_RATE_LIMITS;

export class SocketRateLimiter {
  private readonly windows = new Map<RateBucket, { start: number; count: number }>();

  constructor(
    private readonly limits: Record<
      RateBucket,
      { max: number; windowMs: number }
    > = SOCKET_RATE_LIMITS,
  ) {}

  /** True when the event is allowed. */
  consume(bucket: RateBucket, now = Date.now()): boolean {
    const limit = this.limits[bucket];
    const current = this.windows.get(bucket);
    if (!current || now - current.start >= limit.windowMs) {
      this.windows.set(bucket, { start: now, count: 1 });
      return true;
    }
    if (current.count >= limit.max) return false;
    current.count += 1;
    return true;
  }
}
