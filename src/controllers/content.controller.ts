import type { Request, Response } from 'express';
import { HTTP_STATUS } from '../common/constants/http-status.constants.js';
import { sendSuccess } from '../common/responses/api-response.js';
import { contentService } from '../services/content.service.js';
import { siteSettingsService } from '../services/site-settings.service.js';
import type {
  AdminContentQuery,
  ContentPageCreateBody,
  ContentPageUpdateBody,
} from '../validators/content.validation.js';

const body = <T>(res: Response) => res.locals.validated.body as T;
const params = <T>(res: Response) => res.locals.validated.params as T;
const query = <T>(res: Response) => res.locals.validated.query as T;

type IdParams = { id: number };
type SlugParams = { slug: string };

export const contentController = {
  /** GET /content — module info (keeps the implemented-module mount check green). */
  info(req: Request, res: Response) {
    sendSuccess(req, res, {
      service: 'content',
      endpoints: ['GET /pages', 'GET /pages/:slug'],
    });
  },

  // ---------- public ----------

  async listPages(req: Request, res: Response) {
    sendSuccess(req, res, await contentService.listPublicPages());
  },

  async getPage(req: Request, res: Response) {
    const { slug } = params<SlugParams>(res);
    sendSuccess(req, res, await contentService.getPublicPage(slug));
  },

  /** GET /content/site — public site settings (intro video URL, world-clock embed). */
  async siteSettings(req: Request, res: Response) {
    sendSuccess(req, res, await siteSettingsService.getPublic());
  },

  // ---------- admin ----------

  async listPagesAdmin(req: Request, res: Response) {
    const { q, published, page, limit } = query<AdminContentQuery>(res);
    sendSuccess(
      req,
      res,
      await contentService.listPages({ q, published }, { page, pageSize: limit }),
    );
  },

  async getPageAdmin(req: Request, res: Response) {
    const { id } = params<IdParams>(res);
    sendSuccess(req, res, await contentService.getPage(id));
  },

  async createPage(req: Request, res: Response) {
    sendSuccess(
      req,
      res,
      await contentService.createPage(req.user!, body<ContentPageCreateBody>(res)),
      HTTP_STATUS.CREATED,
    );
  },

  async updatePage(req: Request, res: Response) {
    const { id } = params<IdParams>(res);
    sendSuccess(
      req,
      res,
      await contentService.updatePage(req.user!, id, body<ContentPageUpdateBody>(res)),
    );
  },

  async publishPage(req: Request, res: Response) {
    const { id } = params<IdParams>(res);
    sendSuccess(req, res, await contentService.setPagePublished(req.user!, id, true));
  },

  async unpublishPage(req: Request, res: Response) {
    const { id } = params<IdParams>(res);
    sendSuccess(req, res, await contentService.setPagePublished(req.user!, id, false));
  },

  async deletePage(req: Request, res: Response) {
    const { id } = params<IdParams>(res);
    sendSuccess(req, res, await contentService.deletePage(id));
  },
};
