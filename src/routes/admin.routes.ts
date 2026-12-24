import { Router } from 'express';
import { asyncHandler } from '../common/utils/async-handler.js';
import { USER_ROLES } from '../common/constants/auth.constants.js';
import { adminController } from '../controllers/admin.controller.js';
import { postController } from '../controllers/post.controller.js';
import { requireAuth, requireRole } from '../middleware/auth.middleware.js';
import {
  parseMultipartPost,
  pickMediaFile,
  postMediaFields,
} from '../middleware/post-media.middleware.js';
import { createRateLimiter } from '../middleware/rate-limit.middleware.js';
import { cleanupUploadTempFiles } from '../middleware/upload.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  adminContactIdParamsSchema,
  adminContactQuerySchema,
  adminEmailsQuerySchema,
  adminInterestsQuerySchema,
  adminMemberIdParamsSchema,
  adminMembersQuerySchema,
  adminReportResolveSchema,
  adminReportsQuerySchema,
  adminRoleBodySchema,
  bulkMailSchema,
} from '../validators/admin.validation.js';
import {
  adminContentIdParamsSchema,
  adminContentQuerySchema,
  contentPageCreateSchema,
  contentPageUpdateSchema,
  siteSettingsUpdateSchema,
} from '../validators/content.validation.js';
import { traitCreateSchema, traitUpdateSchema } from '../validators/admin.validation.js';
import { contentController } from '../controllers/content.controller.js';
import { adminPostsQuerySchema, createPostBodySchema } from '../validators/post.validation.js';

/**
 * Back-office API — every route requires an authenticated admin
 * (role claim re-checked live against the database, not just the JWT).
 */
export const adminRouter = Router();

adminRouter.use(requireAuth, requireRole(USER_ROLES.ADMIN));

adminRouter.get('/stats', asyncHandler(adminController.stats));

adminRouter.get(
  '/members',
  validate({ query: adminMembersQuerySchema }),
  asyncHandler(adminController.listMembers),
);

const memberParams = validate({ params: adminMemberIdParamsSchema });
adminRouter.get('/members/:id', memberParams, asyncHandler(adminController.getMember));
adminRouter.post('/members/:id/suspend', memberParams, asyncHandler(adminController.suspendMember));
adminRouter.post(
  '/members/:id/unsuspend',
  memberParams,
  asyncHandler(adminController.unsuspendMember),
);
adminRouter.post('/members/:id/delete', memberParams, asyncHandler(adminController.deleteMember));
adminRouter.post('/members/:id/restore', memberParams, asyncHandler(adminController.restoreMember));
adminRouter.post('/members/:id/activate', memberParams, asyncHandler(adminController.activateMember));
// One validate() call per route — a second call would overwrite
// res.locals.validated and drop the params it already parsed.
const roleSchema = { params: adminMemberIdParamsSchema, body: adminRoleBodySchema };
adminRouter.put(
  '/members/:id/role',
  validate(roleSchema),
  asyncHandler(adminController.setMemberRole),
);
// POST aliases — shared hosts' ModSecurity often 403s PUT/DELETE at the web
// server before the request reaches Node. Same handler, POST always passes.
adminRouter.post(
  '/members/:id/role',
  validate(roleSchema),
  asyncHandler(adminController.setMemberRole),
);

adminRouter.get(
  '/contact-messages',
  validate({ query: adminContactQuerySchema }),
  asyncHandler(adminController.listContactMessages),
);
const contactParams = validate({ params: adminContactIdParamsSchema });
adminRouter.post(
  '/contact-messages/:id/read',
  contactParams,
  asyncHandler(adminController.markContactRead),
);
adminRouter.post(
  '/contact-messages/:id/unread',
  contactParams,
  asyncHandler(adminController.markContactUnread),
);
adminRouter.delete(
  '/contact-messages/:id',
  contactParams,
  asyncHandler(adminController.deleteContactMessage),
);
adminRouter.post(
  '/contact-messages/:id/delete',
  contactParams,
  asyncHandler(adminController.deleteContactMessage),
);

adminRouter.get(
  '/reports',
  validate({ query: adminReportsQuerySchema }),
  asyncHandler(adminController.listReports),
);
adminRouter.post(
  '/reports/:id/resolve',
  validate({ params: adminMemberIdParamsSchema, body: adminReportResolveSchema }),
  asyncHandler(adminController.resolveReport),
);

adminRouter.get(
  '/interests',
  validate({ query: adminInterestsQuerySchema }),
  asyncHandler(adminController.listMemberInterests),
);
adminRouter.delete('/interests/:id', memberParams, asyncHandler(adminController.deleteInterest));
adminRouter.post('/interests/:id/delete', memberParams, asyncHandler(adminController.deleteInterest));

// Trait management — members' profile trait options, previously hardcoded.
adminRouter.get('/traits', asyncHandler(adminController.listTraits));
adminRouter.post(
  '/traits',
  validate({ body: traitCreateSchema }),
  asyncHandler(adminController.createTrait),
);
const traitWriteSchema = { params: adminMemberIdParamsSchema, body: traitUpdateSchema };
adminRouter.put('/traits/:id', validate(traitWriteSchema), asyncHandler(adminController.updateTrait));
adminRouter.post('/traits/:id', validate(traitWriteSchema), asyncHandler(adminController.updateTrait));
adminRouter.delete('/traits/:id', memberParams, asyncHandler(adminController.deleteTrait));
adminRouter.post('/traits/:id/delete', memberParams, asyncHandler(adminController.deleteTrait));

// Site settings — legacy wt/clock.php worldclock embed + the sticky intro video.
adminRouter.get('/site-settings', asyncHandler(adminController.getSiteSettings));
const siteSettingsSchema = { body: siteSettingsUpdateSchema };
adminRouter.put('/site-settings', validate(siteSettingsSchema), asyncHandler(adminController.updateSiteSettings));
adminRouter.post('/site-settings', validate(siteSettingsSchema), asyncHandler(adminController.updateSiteSettings));
const siteMediaLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 10 });
adminRouter.post(
  '/site-settings/video',
  siteMediaLimiter,
  postMediaFields,
  cleanupUploadTempFiles,
  pickMediaFile,
  asyncHandler(adminController.uploadIntroVideo),
);

// Bulk mail — legacy wt/email-mgmt.php: searchable member-email picker plus a
// one-message-to-many-recipients sender. Tight limiter: each send fans out to
// one SMTP call per recipient.
adminRouter.get(
  '/emails',
  validate({ query: adminEmailsQuerySchema }),
  asyncHandler(adminController.listEmails),
);
const bulkMailLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 10 });
adminRouter.post(
  '/mail',
  bulkMailLimiter,
  validate({ body: bulkMailSchema }),
  asyncHandler(adminController.sendBulkMail),
);

// Posts authored by ANY admin account — the manager view. Member-facing
// rules still apply: ?source / ?type filters, same Post shape as GET /posts.
adminRouter.get(
  '/posts',
  validate({ query: adminPostsQuerySchema }),
  asyncHandler(postController.listAdmin),
);

const adminPostLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 30 });
// Admin Posts API — identical contract to POST /posts (JSON, or multipart
// with a `post` JSON field plus an `image` OR `video` file). The post is
// stored under the admin's account and marked source='admin' by the service.
adminRouter.post(
  '/posts',
  adminPostLimiter,
  postMediaFields,
  cleanupUploadTempFiles,
  pickMediaFile,
  parseMultipartPost,
  validate({ body: createPostBodySchema }),
  asyncHandler(postController.create),
);

adminRouter.delete('/posts/:id', memberParams, asyncHandler(adminController.deletePost));
adminRouter.delete('/comments/:id', memberParams, asyncHandler(adminController.deleteComment));
adminRouter.post('/posts/:id/delete', memberParams, asyncHandler(adminController.deletePost));
adminRouter.post('/comments/:id/delete', memberParams, asyncHandler(adminController.deleteComment));

// CMS pages (legacy /wt/node.php): list/create/read/update, publish/unpublish
// toggles, and delete — all JSON; bodies are sanitized HTML.
adminRouter.get(
  '/content/pages',
  validate({ query: adminContentQuerySchema }),
  asyncHandler(contentController.listPagesAdmin),
);
adminRouter.post(
  '/content/pages',
  validate({ body: contentPageCreateSchema }),
  asyncHandler(contentController.createPage),
);
const contentPageParams = validate({ params: adminContentIdParamsSchema });
adminRouter.get('/content/pages/:id', contentPageParams, asyncHandler(contentController.getPageAdmin));
const contentPageWriteSchema = {
  params: adminContentIdParamsSchema,
  body: contentPageUpdateSchema,
};
adminRouter.put(
  '/content/pages/:id',
  validate(contentPageWriteSchema),
  asyncHandler(contentController.updatePage),
);
// POST aliases — shared hosts' ModSecurity often 403s PUT/DELETE before Node.
adminRouter.post(
  '/content/pages/:id',
  validate(contentPageWriteSchema),
  asyncHandler(contentController.updatePage),
);
adminRouter.post(
  '/content/pages/:id/publish',
  contentPageParams,
  asyncHandler(contentController.publishPage),
);
adminRouter.post(
  '/content/pages/:id/unpublish',
  contentPageParams,
  asyncHandler(contentController.unpublishPage),
);
adminRouter.delete('/content/pages/:id', contentPageParams, asyncHandler(contentController.deletePage));
adminRouter.post(
  '/content/pages/:id/delete',
  contentPageParams,
  asyncHandler(contentController.deletePage),
);
