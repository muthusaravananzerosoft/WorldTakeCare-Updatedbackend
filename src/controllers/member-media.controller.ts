import type { Request, Response } from 'express';
import { HTTP_STATUS } from '../common/constants/http-status.constants.js';
import { sendSuccess } from '../common/responses/api-response.js';
import { memberMediaService } from '../services/member-media.service.js';
import type { MemberMediaKind } from '../entities/member-media.types.js';

const params = <T>(res: Response) => res.locals.validated.params as T;
const query = <T>(res: Response) => res.locals.validated.query as T;

/** Member profile media galleries — upload/list/delete photos and videos. */
export const memberMediaController = {
  async listMine(req: Request, res: Response) {
    const q = query<{ kind?: MemberMediaKind; page: number; limit: number }>(res);
    sendSuccess(req, res, await memberMediaService.listMine(req.user!.id, q));
  },

  async upload(req: Request, res: Response) {
    sendSuccess(
      req,
      res,
      await memberMediaService.upload(req.user!.id, req.file),
      HTTP_STATUS.CREATED,
    );
  },

  async listPublic(req: Request, res: Response) {
    const { id } = params<{ id: number }>(res);
    const q = query<{ kind?: MemberMediaKind; page: number; limit: number }>(res);
    sendSuccess(req, res, await memberMediaService.listPublic(id, q));
  },

  async remove(req: Request, res: Response) {
    const { mediaId } = params<{ mediaId: number }>(res);
    sendSuccess(req, res, await memberMediaService.remove(req.user!.id, mediaId));
  },
};
