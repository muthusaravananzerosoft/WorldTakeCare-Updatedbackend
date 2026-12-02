import { Router } from 'express';
import { asyncHandler } from '../common/utils/async-handler.js';
import { presenceController } from '../controllers/presence.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { presenceQuerySchema } from '../validators/presence.validation.js';

export const presenceRouter = Router();

presenceRouter.use(requireAuth);

// GET /presence?userIds=1,2,3
presenceRouter.get(
  '/',
  validate({ query: presenceQuerySchema }),
  asyncHandler(presenceController.statuses),
);
