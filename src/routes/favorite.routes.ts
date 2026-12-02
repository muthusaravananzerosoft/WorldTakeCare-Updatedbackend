import { Router } from 'express';
import { asyncHandler } from '../common/utils/async-handler.js';
import { favoriteController } from '../controllers/favorite.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { createRateLimiter } from '../middleware/rate-limit.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { favoriteTargetParamSchema } from '../validators/favorite.validation.js';

/**
 * Private favourites list — every route requires a Bearer token and the
 * owner identity comes from req.user only. PUT/DELETE are idempotent so
 * the heart button can be retried safely.
 */
const writeLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 30 });

export const favoriteRouter = Router();

favoriteRouter.use(requireAuth);

favoriteRouter.get('/', asyncHandler(favoriteController.list));

favoriteRouter.get(
  '/:userId',
  validate({ params: favoriteTargetParamSchema }),
  asyncHandler(favoriteController.status),
);

favoriteRouter.put(
  '/:userId',
  writeLimiter,
  validate({ params: favoriteTargetParamSchema }),
  asyncHandler(favoriteController.add),
);

favoriteRouter.delete(
  '/:userId',
  writeLimiter,
  validate({ params: favoriteTargetParamSchema }),
  asyncHandler(favoriteController.remove),
);
