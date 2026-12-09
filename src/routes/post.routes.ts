import { Router, type NextFunction, type Request, type Response } from 'express';
import { USER_ROLES } from '../common/constants/auth.constants.js';
import { AppError } from '../common/errors/app-error.js';
import { asyncHandler } from '../common/utils/async-handler.js';
import { postController } from '../controllers/post.controller.js';
import { optionalAuth, requireAuth, requireRole } from '../middleware/auth.middleware.js';
import { createRateLimiter } from '../middleware/rate-limit.middleware.js';
import { cleanupUploadTempFiles, createUpload } from '../middleware/upload.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  POST_IMAGE_MAX_BYTES,
  POST_IMAGE_MIME_TYPES,
  POST_MEDIA_MIME_TYPES,
  POST_VIDEO_MAX_BYTES,
  POST_VIDEO_MIME_TYPES,
} from '../services/post.service.js';
import {
  commentBodySchema,
  commentIdParamSchema,
  createCommentBodySchema,
  createPostBodySchema,
  listCommentsQuerySchema,
  listPostsQuerySchema,
  listReportsQuerySchema,
  paginationQuerySchema,
  postIdParamSchema,
  reportBodySchema,
  reportIdParamSchema,
  reportStatusBodySchema,
  updatePostBodySchema,
} from '../validators/post.validation.js';

/**
 * Travel posts + comments (v2). Reads are public but personalised when a
 * Bearer token is sent (visibility, isLiked, isSaved). Visibility, blocks
 * and owner-or-admin rules are enforced in the service/repository — a post
 * the caller can't see is always a neutral 404.
 */
const writeLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 30 });
const reactionLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 20 });
const reportLimiter = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 5 });

/** Multer cap = video max (200 MB); the service enforces per-type limits by signature. Disk-buffered so videos stream to a temp file, never RAM. */
const mediaUpload = createUpload({
  allowedMimeTypes: POST_MEDIA_MIME_TYPES,
  maxFileSizeBytes: POST_VIDEO_MAX_BYTES,
  storage: 'disk',
});

/** Dedicated single-type uploads — /posts/:id/photo and /posts/:id/video. */
const photoUpload = createUpload({
  allowedMimeTypes: POST_IMAGE_MIME_TYPES,
  maxFileSizeBytes: POST_IMAGE_MAX_BYTES,
});
const videoUpload = createUpload({
  allowedMimeTypes: POST_VIDEO_MIME_TYPES,
  maxFileSizeBytes: POST_VIDEO_MAX_BYTES,
  storage: 'disk',
});

/** Accepts the media under field "image" or "video"; normalizes to req.file. */
const postMediaFields = mediaUpload.fields([
  { name: 'image', maxCount: 1 },
  { name: 'video', maxCount: 1 },
]);

/** Collapses req.files → req.file; rejects a request carrying both. */
function pickMediaFile(req: Request, _res: Response, next: NextFunction) {
  const files = req.files as { image?: Express.Multer.File[]; video?: Express.Multer.File[] } | undefined;
  const image = files?.image?.[0];
  const video = files?.video?.[0];
  if (image && video) {
    next(AppError.badRequest('Send either an image or a video, not both'));
    return;
  }
  req.file = image ?? video;
  next();
}

/** Multipart POST /posts carries the JSON payload in a `post` form field. */
function parseMultipartPost(req: Request, _res: Response, next: NextFunction) {
  if (typeof req.body?.post === 'string') {
    try {
      req.body = JSON.parse(req.body.post);
    } catch {
      next(AppError.badRequest('The post field must be valid JSON'));
      return;
    }
  }
  next();
}

export const postRouter = Router();

postRouter.get(
  '/',
  optionalAuth,
  validate({ query: listPostsQuerySchema }),
  asyncHandler(postController.list),
);

postRouter.post(
  '/',
  writeLimiter,
  requireAuth,
  postMediaFields,
  cleanupUploadTempFiles,
  pickMediaFile,
  parseMultipartPost,
  validate({ body: createPostBodySchema }),
  asyncHandler(postController.create),
);

// Literal paths before /:id.
postRouter.get(
  '/saved',
  requireAuth,
  validate({ query: paginationQuerySchema }),
  asyncHandler(postController.listSaved),
);

postRouter.get(
  '/reports',
  requireAuth,
  requireRole(USER_ROLES.ADMIN),
  validate({ query: listReportsQuerySchema }),
  asyncHandler(postController.listReports),
);

postRouter.patch(
  '/reports/:reportId',
  writeLimiter,
  requireAuth,
  requireRole(USER_ROLES.ADMIN),
  validate({ params: reportIdParamSchema, body: reportStatusBodySchema }),
  asyncHandler(postController.updateReport),
);

postRouter.get(
  '/:id',
  optionalAuth,
  validate({ params: postIdParamSchema }),
  asyncHandler(postController.getById),
);

postRouter.patch(
  '/:id',
  writeLimiter,
  requireAuth,
  validate({ params: postIdParamSchema, body: updatePostBodySchema }),
  asyncHandler(postController.update),
);

postRouter.delete(
  '/:id',
  writeLimiter,
  requireAuth,
  validate({ params: postIdParamSchema }),
  asyncHandler(postController.remove),
);

postRouter.post(
  '/:id/image',
  writeLimiter,
  requireAuth,
  validate({ params: postIdParamSchema }),
  postMediaFields,
  cleanupUploadTempFiles,
  pickMediaFile,
  asyncHandler(postController.setImage),
);

postRouter.delete(
  '/:id/image',
  writeLimiter,
  requireAuth,
  validate({ params: postIdParamSchema }),
  asyncHandler(postController.removeImage),
);

// Dedicated single-type uploads — same storage/model, stricter contracts.
postRouter.post(
  '/:id/photo',
  writeLimiter,
  requireAuth,
  validate({ params: postIdParamSchema }),
  photoUpload.single('photo'),
  asyncHandler(postController.setPhoto),
);

postRouter.post(
  '/:id/video',
  writeLimiter,
  requireAuth,
  validate({ params: postIdParamSchema }),
  videoUpload.single('video'),
  cleanupUploadTempFiles,
  asyncHandler(postController.setVideo),
);

postRouter.put(
  '/:id/like',
  reactionLimiter,
  requireAuth,
  validate({ params: postIdParamSchema }),
  asyncHandler(postController.like),
);

postRouter.delete(
  '/:id/like',
  reactionLimiter,
  requireAuth,
  validate({ params: postIdParamSchema }),
  asyncHandler(postController.unlike),
);

postRouter.put(
  '/:id/save',
  reactionLimiter,
  requireAuth,
  validate({ params: postIdParamSchema }),
  asyncHandler(postController.save),
);

postRouter.delete(
  '/:id/save',
  reactionLimiter,
  requireAuth,
  validate({ params: postIdParamSchema }),
  asyncHandler(postController.unsave),
);

postRouter.post(
  '/:id/report',
  reportLimiter,
  requireAuth,
  validate({ params: postIdParamSchema, body: reportBodySchema }),
  asyncHandler(postController.report),
);

postRouter.get(
  '/:id/comments',
  optionalAuth,
  validate({ params: postIdParamSchema, query: listCommentsQuerySchema }),
  asyncHandler(postController.listComments),
);

postRouter.post(
  '/:id/comments',
  writeLimiter,
  requireAuth,
  validate({ params: postIdParamSchema, body: createCommentBodySchema }),
  asyncHandler(postController.addComment),
);

postRouter.get(
  '/:id/comments/:commentId/replies',
  optionalAuth,
  validate({ params: commentIdParamSchema, query: paginationQuerySchema }),
  asyncHandler(postController.listReplies),
);

postRouter.post(
  '/:id/comments/:commentId/replies',
  writeLimiter,
  requireAuth,
  validate({ params: commentIdParamSchema, body: commentBodySchema }),
  asyncHandler(postController.addReply),
);

postRouter.patch(
  '/:id/comments/:commentId',
  writeLimiter,
  requireAuth,
  validate({ params: commentIdParamSchema, body: commentBodySchema }),
  asyncHandler(postController.updateComment),
);

postRouter.delete(
  '/:id/comments/:commentId',
  writeLimiter,
  requireAuth,
  validate({ params: commentIdParamSchema }),
  asyncHandler(postController.deleteComment),
);

postRouter.put(
  '/:id/comments/:commentId/like',
  reactionLimiter,
  requireAuth,
  validate({ params: commentIdParamSchema }),
  asyncHandler(postController.likeComment),
);

postRouter.delete(
  '/:id/comments/:commentId/like',
  reactionLimiter,
  requireAuth,
  validate({ params: commentIdParamSchema }),
  asyncHandler(postController.unlikeComment),
);
