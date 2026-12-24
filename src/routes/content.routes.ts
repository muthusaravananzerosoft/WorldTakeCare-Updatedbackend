import { Router } from 'express';
import { asyncHandler } from '../common/utils/async-handler.js';
import { contentController } from '../controllers/content.controller.js';
import { validate } from '../middleware/validate.middleware.js';
import { contentPageSlugParamsSchema } from '../validators/content.validation.js';

/**
 * Public CMS pages (About Us, Terms of Use, Privacy Policy, ...) — no auth;
 * only published pages are visible. Admin management lives under
 * /api/v1/admin/content/pages (see admin.routes.ts).
 */
export const contentRouter = Router();

contentRouter.get('/', contentController.info);
contentRouter.get('/site', asyncHandler(contentController.siteSettings));
contentRouter.get('/pages', asyncHandler(contentController.listPages));
contentRouter.get(
  '/pages/:slug',
  validate({ params: contentPageSlugParamsSchema }),
  asyncHandler(contentController.getPage),
);
