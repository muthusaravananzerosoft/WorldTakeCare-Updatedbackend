import type { Request, Response } from 'express';
import { HTTP_STATUS } from '../common/constants/http-status.constants.js';
import { sendSuccess } from '../common/responses/api-response.js';
import type {
  CreateGuideReviewInput,
  UpdateGuideReviewInput,
} from '../entities/guide-review.types.js';
import { guideReviewService } from '../services/guide-review.service.js';

const body = <T>(res: Response) => res.locals.validated.body as T;
const params = <T>(res: Response) => res.locals.validated.params as T;
const query = <T>(res: Response) => res.locals.validated.query as T;

interface ListQuery {
  guideId: number;
  page: number;
  limit: number;
}

export const guideReviewController = {
  async create(req: Request, res: Response) {
    const result = await guideReviewService.create(req.user!, body<CreateGuideReviewInput>(res));
    sendSuccess(req, res, result, HTTP_STATUS.CREATED);
  },

  async list(req: Request, res: Response) {
    const q = query<ListQuery>(res);
    const result = await guideReviewService.listByGuide(q.guideId, {
      page: q.page,
      pageSize: q.limit,
    });
    sendSuccess(req, res, result);
  },

  async update(req: Request, res: Response) {
    const { id } = params<{ id: number }>(res);
    const result = await guideReviewService.update(id, req.user!.id, body<UpdateGuideReviewInput>(res));
    sendSuccess(req, res, result);
  },

  async remove(req: Request, res: Response) {
    const { id } = params<{ id: number }>(res);
    await guideReviewService.remove(id, req.user!.id);
    sendSuccess(req, res, { deleted: true });
  },
};
