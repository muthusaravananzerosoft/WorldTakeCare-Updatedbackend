import { Router } from 'express';
import { asyncHandler } from '../common/utils/async-handler.js';
import { friendController } from '../controllers/friend.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { createRateLimiter } from '../middleware/rate-limit.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  friendUserIdParamSchema,
  listFriendRequestsQuerySchema,
  listFriendsQuerySchema,
  sendFriendRequestBodySchema,
} from '../validators/friend.validation.js';

/**
 * Friends — every route requires a Bearer token and the acting user comes
 * from req.user only. Friend lists are private to their owner. All state
 * changes are POST/DELETE (never GET — legacy bug B-05).
 */
const requestLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 20 });
const writeLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 30 });

const userParam = validate({ params: friendUserIdParamSchema });
const pageQuery = validate({ query: listFriendRequestsQuerySchema });

export const friendRouter = Router();

friendRouter.use(requireAuth);

friendRouter.get(
  '/',
  validate({ query: listFriendsQuerySchema }),
  asyncHandler(friendController.list),
);
friendRouter.get('/counts', asyncHandler(friendController.counts));
friendRouter.get('/status/:userId', userParam, asyncHandler(friendController.status));
friendRouter.get('/mutual/:userId', userParam, asyncHandler(friendController.mutual));

friendRouter.get('/requests/incoming', pageQuery, asyncHandler(friendController.incoming));
friendRouter.get('/requests/outgoing', pageQuery, asyncHandler(friendController.outgoing));
friendRouter.post(
  '/requests',
  requestLimiter,
  validate({ body: sendFriendRequestBodySchema }),
  asyncHandler(friendController.sendRequest),
);
friendRouter.post('/requests/seen', writeLimiter, asyncHandler(friendController.markSeen));
friendRouter.post(
  '/requests/:userId/accept',
  writeLimiter,
  userParam,
  asyncHandler(friendController.accept),
);
friendRouter.post(
  '/requests/:userId/decline',
  writeLimiter,
  userParam,
  asyncHandler(friendController.decline),
);
friendRouter.delete(
  '/requests/:userId',
  writeLimiter,
  userParam,
  asyncHandler(friendController.cancel),
);

friendRouter.delete('/:userId', writeLimiter, userParam, asyncHandler(friendController.unfriend));
