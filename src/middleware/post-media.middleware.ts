import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../common/errors/app-error.js';
import {
  POST_MEDIA_MIME_TYPES,
  POST_VIDEO_MAX_BYTES,
} from '../services/post.service.js';
import { createUpload } from './upload.middleware.js';

/**
 * Shared post-media upload chain used by both POST /posts and the admin-post
 * API (POST /admin/posts). Multer cap = video max (200 MB); the service
 * enforces per-type limits by signature. Disk-buffered so videos stream to a
 * temp file, never RAM.
 */
const mediaUpload = createUpload({
  allowedMimeTypes: POST_MEDIA_MIME_TYPES,
  maxFileSizeBytes: POST_VIDEO_MAX_BYTES,
  storage: 'disk',
});

/** Accepts the media under field "image" or "video"; normalizes to req.file. */
export const postMediaFields = mediaUpload.fields([
  { name: 'image', maxCount: 1 },
  { name: 'video', maxCount: 1 },
]);

/** Collapses req.files → req.file; rejects a request carrying both. */
export function pickMediaFile(req: Request, _res: Response, next: NextFunction) {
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

/** Multipart post creates carry the JSON payload in a `post` form field. */
export function parseMultipartPost(req: Request, _res: Response, next: NextFunction) {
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
