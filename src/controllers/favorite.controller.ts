import type { Request, Response } from 'express';
import { sendSuccess } from '../common/responses/api-response.js';
import { favoriteService } from '../services/favorite.service.js';

const params = <T>(res: Response) => res.locals.validated.params as T;

export const favoriteController = {
  async list(req: Request, res: Response) {
    sendSuccess(req, res, await favoriteService.list(req.user!.id));
  },

  async status(req: Request, res: Response) {
    const { userId } = params<{ userId: number }>(res);
    sendSuccess(req, res, await favoriteService.status(req.user!.id, userId));
  },

  async add(req: Request, res: Response) {
    const { userId } = params<{ userId: number }>(res);
    sendSuccess(req, res, await favoriteService.add(req.user!.id, userId));
  },

  async remove(req: Request, res: Response) {
    const { userId } = params<{ userId: number }>(res);
    sendSuccess(req, res, await favoriteService.remove(req.user!.id, userId));
  },
};
