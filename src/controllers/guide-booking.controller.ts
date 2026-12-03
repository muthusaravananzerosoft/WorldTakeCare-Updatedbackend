import type { Request, Response } from 'express';
import { HTTP_STATUS } from '../common/constants/http-status.constants.js';
import { sendSuccess } from '../common/responses/api-response.js';
import type {
  CreateGuideBookingInput,
  GuideBookingListFilters,
} from '../entities/guide-booking.types.js';
import { guideBookingService } from '../services/guide-booking.service.js';

const body = <T>(res: Response) => res.locals.validated.body as T;
const params = <T>(res: Response) => res.locals.validated.params as T;
const query = <T>(res: Response) => res.locals.validated.query as T;

interface ListQuery extends GuideBookingListFilters {
  page: number;
  limit: number;
}

export const guideBookingController = {
  async create(req: Request, res: Response) {
    const result = await guideBookingService.create(req.user!, body<CreateGuideBookingInput>(res));
    sendSuccess(req, res, result, HTTP_STATUS.CREATED);
  },

  async list(req: Request, res: Response) {
    const q = query<ListQuery>(res);
    const result = await guideBookingService.list(
      req.user!.id,
      { status: q.status, type: q.type },
      { page: q.page, pageSize: q.limit },
    );
    sendSuccess(req, res, result);
  },

  async getById(req: Request, res: Response) {
    const { id } = params<{ id: number }>(res);
    sendSuccess(req, res, await guideBookingService.getById(id, req.user!.id));
  },

  async accept(req: Request, res: Response) {
    const { id } = params<{ id: number }>(res);
    sendSuccess(req, res, await guideBookingService.respond(id, req.user!.id, 'accept'));
  },

  async decline(req: Request, res: Response) {
    const { id } = params<{ id: number }>(res);
    sendSuccess(req, res, await guideBookingService.respond(id, req.user!.id, 'decline'));
  },

  async cancel(req: Request, res: Response) {
    const { id } = params<{ id: number }>(res);
    sendSuccess(req, res, await guideBookingService.cancel(id, req.user!.id));
  },
};
