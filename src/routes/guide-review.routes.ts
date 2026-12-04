import { Router } from 'express';
import { asyncHandler } from '../common/utils/async-handler.js';
import { guideReviewController } from '../controllers/guide-review.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { createRateLimiter } from '../middleware/rate-limit.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  createGuideReviewBodySchema,
  guideReviewIdParamSchema,
  listGuideReviewsQuerySchema,
  updateGuideReviewBodySchema,
} from '../validators/guide-review.validation.js';

/**
 * Public reads + member-owned writes. The review's member/guide identity is
 * derived from the qualifying booking on the server — never from the body.
 */
const writeLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 20 });

export const guideReviewRouter = Router();

guideReviewRouter.get(
  '/',
  validate({ query: listGuideReviewsQuerySchema }),
  asyncHandler(guideReviewController.list),
);
guideReviewRouter.post(
  '/',
  requireAuth,
  writeLimiter,
  validate({ body: createGuideReviewBodySchema }),
  asyncHandler(guideReviewController.create),
);
guideReviewRouter.patch(
  '/:id',
  requireAuth,
  writeLimiter,
  validate({ params: guideReviewIdParamSchema, body: updateGuideReviewBodySchema }),
  asyncHandler(guideReviewController.update),
);
guideReviewRouter.delete(
  '/:id',
  requireAuth,
  writeLimiter,
  validate({ params: guideReviewIdParamSchema }),
  asyncHandler(guideReviewController.remove),
);
