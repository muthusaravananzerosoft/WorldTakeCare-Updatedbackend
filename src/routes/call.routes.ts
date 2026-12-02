import { Router } from 'express';
import { asyncHandler } from '../common/utils/async-handler.js';
import { callController } from '../controllers/call.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { callHistoryQuerySchema } from '../validators/call.validation.js';

/** Audio/video calls — signaling itself is Socket.io; REST serves ICE config + history. */
export const callRouter = Router();

callRouter.use(requireAuth);

// GET /calls → same as /calls/history.
callRouter.get(
  '/',
  validate({ query: callHistoryQuerySchema }),
  asyncHandler(callController.history),
);
callRouter.get(
  '/history',
  validate({ query: callHistoryQuerySchema }),
  asyncHandler(callController.history),
);
callRouter.get('/ice-servers', asyncHandler(callController.iceServers));
