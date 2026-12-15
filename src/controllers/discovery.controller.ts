import type { Request, Response } from 'express';
import { sendSuccess } from '../common/responses/api-response.js';
import type { MemberDiscoveryFilters } from '../entities/profile.types.js';
import { profileService } from '../services/profile.service.js';

const query = <T>(res: Response) => res.locals.validated.query as T;

interface MemberDiscoveryQuery extends MemberDiscoveryFilters {
  page: number;
  limit: number;
}

export const discoveryController = {
  async listMembers(req: Request, res: Response) {
    const { page, limit, ...filters } = query<MemberDiscoveryQuery>(res);
    sendSuccess(
      req,
      res,
      await profileService.discoverMembers(filters, page, limit, req.user?.id),
    );
  },

  /** Interest-based matches — requires the member's saved interests/traits. */
  async listMatches(req: Request, res: Response) {
    const { page, limit } = query<{ page: number; limit: number }>(res);
    sendSuccess(req, res, await profileService.matchMembers(req.user!.id, page, limit));
  },

  /** All eligible members scored by interest match, best first, 0% last. */
  async listMatchedAll(req: Request, res: Response) {
    const { page, limit, ...filters } = query<MemberDiscoveryQuery>(res);
    sendSuccess(
      req,
      res,
      await profileService.matchedAllMembers(req.user!.id, filters, page, limit),
    );
  },
};
