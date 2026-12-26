import { Router, type NextFunction, type Request, type Response } from 'express';
import { AppError } from '../common/errors/app-error.js';
import { asyncHandler } from '../common/utils/async-handler.js';
import { memberMediaController } from '../controllers/member-media.controller.js';
import { profileController } from '../controllers/profile.controller.js';
import { optionalAuth, requireAuth } from '../middleware/auth.middleware.js';
import { pickMediaFile, postMediaFields } from '../middleware/post-media.middleware.js';
import { createRateLimiter } from '../middleware/rate-limit.middleware.js';
import { createUpload } from '../middleware/upload.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  memberMediaIdParamSchema,
  memberMediaQuerySchema,
} from '../validators/member-media.validation.js';
import {
  memberIdParamSchema,
  newestMembersQuerySchema,
  updateProfileSchema,
} from '../validators/profile.validation.js';

/**
 * Member profile — the authenticated member's own profile only. Identity
 * comes from req.user; a user id in the body is never accepted. One PUT
 * saves all account-page sections (personal, locations, visited and
 * visiting countries) plus the profile photo and cover image in a single
 * transaction. JSON bodies update text only; multipart bodies carry the
 * same payload in a `profile` JSON field plus optional `profileImage` /
 * `coverImage` files.
 */
const writeLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 20 });
/** Gallery uploads are heavier — same write cadence as chat media. */
const mediaWriteLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 30 });
/** Images + MP3 background music ride the same multipart PUT; the service validates each field's real signature. */
const imageUpload = createUpload({
  allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'audio/mpeg'],
  maxFileSizeBytes: 15 * 1024 * 1024,
});

/**
 * Multipart PUTs carry the profile payload as a JSON string in a `profile`
 * form field — decode it into req.body so validation sees the same shape
 * as a JSON request.
 */
function parseMultipartProfile(req: Request, _res: Response, next: NextFunction) {
  if (typeof req.body?.profile === 'string') {
    try {
      req.body = JSON.parse(req.body.profile);
    } catch {
      next(AppError.badRequest('The profile field must be valid JSON'));
      return;
    }
  }
  next();
}

export const userRouter = Router();

// Public — newest members for the homepage list (legacy front_new_members).
userRouter.get(
  '/newest',
  optionalAuth,
  validate({ query: newestMembersQuerySchema }),
  asyncHandler(profileController.newest),
);

// Public — today's birthdays (legacy front_member_birthdays); authed callers
// also get isMyBirthday + shared (legacy user-friends-bday). Declared before
// /:id so the literal segment is not eaten by the param route.
userRouter.get(
  '/birthdays',
  optionalAuth,
  validate({ query: newestMembersQuerySchema }),
  asyncHandler(profileController.birthdays),
);

// Own profile media gallery — declared BEFORE /:id/media so "me" is not eaten
// by the param route. Same upload contract as posts: a single image or video
// file field per request (never both).
userRouter.get(
  '/me/media',
  requireAuth,
  validate({ query: memberMediaQuerySchema }),
  asyncHandler(memberMediaController.listMine),
);
userRouter.post(
  '/me/media',
  requireAuth,
  mediaWriteLimiter,
  postMediaFields,
  pickMediaFile,
  asyncHandler(memberMediaController.upload),
);
userRouter.delete(
  '/me/media/:mediaId',
  requireAuth,
  mediaWriteLimiter,
  validate({ params: memberMediaIdParamSchema }),
  asyncHandler(memberMediaController.remove),
);

// Public — a member's photo/video gallery (the media their profile page shows).
userRouter.get(
  '/:id/media',
  optionalAuth,
  validate({ params: memberIdParamSchema, query: memberMediaQuerySchema }),
  asyncHandler(memberMediaController.listPublic),
);

// Public — single member profile page (dob/zip/timezone hidden; 404 unless
// the user is an active, visible member).
userRouter.get(
  '/:id',
  optionalAuth,
  validate({ params: memberIdParamSchema }),
  asyncHandler(profileController.publicMember),
);

userRouter.use(requireAuth);

userRouter.get('/me/profile', asyncHandler(profileController.get));

userRouter.put(
  '/me/profile',
  writeLimiter,
  imageUpload.fields([
    { name: 'profileImage', maxCount: 1 },
    { name: 'coverImage', maxCount: 1 },
    { name: 'backgroundMusic', maxCount: 1 },
  ]),
  parseMultipartProfile,
  validate({ body: updateProfileSchema }),
  asyncHandler(profileController.update),
);
