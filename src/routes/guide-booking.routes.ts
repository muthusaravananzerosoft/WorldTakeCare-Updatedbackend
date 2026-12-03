import { Router } from 'express';
import { asyncHandler } from '../common/utils/async-handler.js';
import { guideBookingController } from '../controllers/guide-booking.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { createRateLimiter } from '../middleware/rate-limit.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  createGuideBookingBodySchema,
  guideBookingIdParamSchema,
  listGuideBookingsQuerySchema,
} from '../validators/guide-booking.validation.js';

/**
 * Member → guide booking requests. Members create and cancel; the addressed
 * guide accepts or declines. Identity always comes from the Bearer token.
 */
const writeLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 30 });

export const guideBookingRouter = Router();

guideBookingRouter.use(requireAuth);

guideBookingRouter.get(
  '/',
  validate({ query: listGuideBookingsQuerySchema }),
  asyncHandler(guideBookingController.list),
);
guideBookingRouter.post(
  '/',
  writeLimiter,
  validate({ body: createGuideBookingBodySchema }),
  asyncHandler(guideBookingController.create),
);
guideBookingRouter.get(
  '/:id',
  validate({ params: guideBookingIdParamSchema }),
  asyncHandler(guideBookingController.getById),
);
guideBookingRouter.patch(
  '/:id/accept',
  writeLimiter,
  validate({ params: guideBookingIdParamSchema }),
  asyncHandler(guideBookingController.accept),
);
guideBookingRouter.patch(
  '/:id/decline',
  writeLimiter,
  validate({ params: guideBookingIdParamSchema }),
  asyncHandler(guideBookingController.decline),
);
guideBookingRouter.patch(
  '/:id/cancel',
  writeLimiter,
  validate({ params: guideBookingIdParamSchema }),
  asyncHandler(guideBookingController.cancel),
);
