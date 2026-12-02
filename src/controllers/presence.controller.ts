import type { Request, Response } from 'express';
import { sendSuccess } from '../common/responses/api-response.js';
import { presenceService } from '../services/presence.service.js';

const query = <T>(res: Response) => res.locals.validated.query as T;

export const presenceController = {
  /** Online / last seen — only for users the caller is connected with. */
  async statuses(req: Request, res: Response) {
    const { userIds } = query<{ userIds: number[] }>(res);
    sendSuccess(req, res, { statuses: await presenceService.statusesFor(req.user!.id, userIds) });
  },
};
