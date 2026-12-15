import { Router } from 'express';
import { asyncHandler } from '../common/utils/async-handler.js';
import { notificationController } from '../controllers/notification.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { createRateLimiter } from '../middleware/rate-limit.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  listNotificationsQuerySchema,
  notificationIdParamSchema,
} from '../validators/notification.validation.js';

const writeLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 60 });

export const notificationRouter = Router();

notificationRouter.use(requireAuth);

notificationRouter.get(
  '/',
  validate({ query: listNotificationsQuerySchema }),
  asyncHandler(notificationController.list),
);
notificationRouter.get('/unread-count', asyncHandler(notificationController.unreadCount));
notificationRouter.post('/read-all', writeLimiter, asyncHandler(notificationController.markAllRead));
notificationRouter.post(
  '/:id/read',
  writeLimiter,
  validate({ params: notificationIdParamSchema }),
  asyncHandler(notificationController.markRead),
);
