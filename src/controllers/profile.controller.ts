import type { Request, Response } from 'express';
import { sendSuccess } from '../common/responses/api-response.js';
import type { UpdateProfileInput } from '../entities/profile.types.js';
import { profileService } from '../services/profile.service.js';

const body = <T>(res: Response) => res.locals.validated.body as T;
const params = <T>(res: Response) => res.locals.validated.params as T;
const query = <T>(res: Response) => res.locals.validated.query as T;

export const profileController = {
  async newest(req: Request, res: Response) {
    const { limit } = query<{ limit: number }>(res);
    sendSuccess(req, res, await profileService.newestMembers(limit, req.user?.id));
  },

  async birthdays(req: Request, res: Response) {
    const { limit } = query<{ limit: number }>(res);
    sendSuccess(req, res, await profileService.birthdayMembers(limit, req.user?.id));
  },

  async publicMember(req: Request, res: Response) {
    const { id } = params<{ id: number }>(res);
    sendSuccess(req, res, await profileService.getPublicMember(id, req.user?.id));
  },

  async get(req: Request, res: Response) {
    sendSuccess(req, res, await profileService.getProfile(req.user!.id));
  },

  async update(req: Request, res: Response) {
    const uploaded = req.files as
      | {
          profileImage?: Express.Multer.File[];
          coverImage?: Express.Multer.File[];
          backgroundMusic?: Express.Multer.File[];
        }
      | undefined;
    sendSuccess(
      req,
      res,
      await profileService.updateProfile(req.user!.id, body<UpdateProfileInput>(res), {
        profileImage: uploaded?.profileImage?.[0],
        coverImage: uploaded?.coverImage?.[0],
        backgroundMusic: uploaded?.backgroundMusic?.[0],
      }),
    );
  },
};
