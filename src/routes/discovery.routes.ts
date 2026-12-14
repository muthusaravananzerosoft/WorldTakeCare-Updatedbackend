import { Router } from 'express';
import { asyncHandler } from '../common/utils/async-handler.js';
import { discoveryController } from '../controllers/discovery.controller.js';
import { optionalAuth, requireAuth } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  memberDiscoveryQuerySchema,
  memberMatchQuerySchema,
} from '../validators/discovery.validation.js';

export const discoveryRouter = Router();

discoveryRouter.get(
  '/members',
  optionalAuth,
  validate({ query: memberDiscoveryQuerySchema }),
  asyncHandler(discoveryController.listMembers),
);

// Interest-based matching — needs the logged-in member's interests.
discoveryRouter.get(
  '/members/matches',
  requireAuth,
  validate({ query: memberMatchQuerySchema }),
  asyncHandler(discoveryController.listMatches),
);

// Every eligible member with a matchPercentage — matches first, 0% last.
discoveryRouter.get(
  '/members/matched-all',
  requireAuth,
  validate({ query: memberMatchQuerySchema }),
  asyncHandler(discoveryController.listMatchedAll),
);
