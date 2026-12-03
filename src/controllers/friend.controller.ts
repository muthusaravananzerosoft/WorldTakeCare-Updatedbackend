import type { Request, Response } from 'express';
import { HTTP_STATUS } from '../common/constants/http-status.constants.js';
import { sendSuccess } from '../common/responses/api-response.js';
import type { FriendRequestDirection } from '../entities/friend.types.js';
import { friendService, type FriendListQuery } from '../services/friend.service.js';

const body = <T>(res: Response) => res.locals.validated.body as T;
const params = <T>(res: Response) => res.locals.validated.params as T;
const query = <T>(res: Response) => res.locals.validated.query as T;

const otherId = (res: Response) => params<{ userId: number }>(res).userId;

const listRequests = (direction: FriendRequestDirection) => async (req: Request, res: Response) => {
  const q = query<{ page: number; limit: number }>(res);
  sendSuccess(req, res, await friendService.requests(req.user!.id, direction, q.page, q.limit));
};

export const friendController = {
  async list(req: Request, res: Response) {
    sendSuccess(req, res, await friendService.list(req.user!.id, query<FriendListQuery>(res)));
  },

  async counts(req: Request, res: Response) {
    sendSuccess(req, res, await friendService.counts(req.user!.id));
  },

  async status(req: Request, res: Response) {
    sendSuccess(req, res, await friendService.status(req.user!.id, otherId(res)));
  },

  async mutual(req: Request, res: Response) {
    sendSuccess(req, res, await friendService.mutual(req.user!.id, otherId(res)));
  },

  incoming: listRequests('incoming'),
  outgoing: listRequests('outgoing'),

  async sendRequest(req: Request, res: Response) {
    const { userId } = body<{ userId: number }>(res);
    const result = await friendService.sendRequest(req.user!, userId);
    sendSuccess(req, res, result, result.autoAccepted ? HTTP_STATUS.OK : HTTP_STATUS.CREATED);
  },

  async markSeen(req: Request, res: Response) {
    sendSuccess(req, res, await friendService.markRequestsSeen(req.user!.id));
  },

  async accept(req: Request, res: Response) {
    sendSuccess(req, res, await friendService.accept(req.user!.id, otherId(res)));
  },

  async decline(req: Request, res: Response) {
    sendSuccess(req, res, await friendService.decline(req.user!.id, otherId(res)));
  },

  async cancel(req: Request, res: Response) {
    sendSuccess(req, res, await friendService.cancel(req.user!.id, otherId(res)));
  },

  async unfriend(req: Request, res: Response) {
    sendSuccess(req, res, await friendService.unfriend(req.user!.id, otherId(res)));
  },
};
