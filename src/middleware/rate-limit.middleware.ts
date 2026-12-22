import rateLimit from 'express-rate-limit';
import type { Request, RequestHandler } from 'express';
import { ERROR_CODES } from '../common/constants/error-codes.constants.js';
import { HTTP_STATUS } from '../common/constants/http-status.constants.js';
import { AppError } from '../common/errors/app-error.js';
import { env } from '../config/env.config.js';

export interface RateLimitOptions {
  windowMs?: number;
  max?: number;
  /** Return true to leave a request uncounted. */
  skip?: (req: Request) => boolean;
}

/**
 * Creates an IP-based rate limiter. Exceeding the limit produces the standard
 * 429 JSON error instead of an HTML/plain-text response.
 */
export function createRateLimiter(options: RateLimitOptions = {}): RequestHandler {
  return rateLimit({
    windowMs: options.windowMs ?? env.RATE_LIMIT_WINDOW_MS,
    limit: options.max ?? env.RATE_LIMIT_MAX,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    ...(options.skip ? { skip: options.skip } : {}),
    handler: (_req, _res, next) => {
      next(
        new AppError(
          HTTP_STATUS.TOO_MANY_REQUESTS,
          ERROR_CODES.TOO_MANY_REQUESTS,
          'Too many requests, please try again later',
        ),
      );
    },
  });
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Default limiter mounted on /api/v1 — a write/abuse throttle only.
 * GET/HEAD/OPTIONS are not counted: the web app legitimately fans out dozens
 * of reads per page (feeds, filters, polling), and real users share IPs
 * (office NAT, mobile CGNAT), so counting reads produced constant 429s for
 * normal browsing. Per-route write limiters and the host WAF still apply.
 */
export const apiLimiter = createRateLimiter({
  skip: (req) => SAFE_METHODS.has(req.method),
});
