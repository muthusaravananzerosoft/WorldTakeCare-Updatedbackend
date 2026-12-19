import { z } from 'zod';
import {
  COMMENT_SORTS,
  POST_LIMITS,
  POST_SOURCES,
  POST_TYPES,
  POST_VISIBILITIES,
  REPORT_REASONS,
  REPORT_STATUSES,
} from '../entities/post.types.js';

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD')
  .refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)), 'Invalid date');

export const IMAGE_URL_REJECTED_MESSAGE =
  'imageUrl is no longer accepted — upload the file instead (multipart field "image" on POST /posts, or POST /posts/:id/image)';

/** Empty / whitespace-only strings become null (optional titles, notes). */
const emptyToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);

/**
 * External image URLs are no longer accepted on writes (they were never
 * checked — legacy bug B-29 territory). `null`/"" mean "no image".
 */
const imageUrlField = z
  .unknown()
  .optional()
  .superRefine((v, ctx) => {
    if (v !== undefined && v !== null && v !== '') {
      ctx.addIssue({ code: 'custom', message: IMAGE_URL_REJECTED_MESSAGE });
    }
  });

const visibility = z.enum(POST_VISIBILITIES);

const storyBody = z.object({
  type: z.literal('story'),
  visibility: visibility.default('public'),
  title: z.string().trim().min(1).max(POST_LIMITS.titleMax),
  description: z.string().trim().min(1).max(POST_LIMITS.storyDescriptionMax),
  publishedDate: isoDate,
  imageUrl: imageUrlField.transform(() => undefined),
});

const statusBody = z.object({
  type: z.literal('status'),
  visibility: visibility.default('public'),
  title: z.preprocess(
    emptyToNull,
    z.string().trim().max(POST_LIMITS.titleMax).nullable().optional(),
  ),
  description: z.string().trim().min(1).max(POST_LIMITS.statusDescriptionMax),
  publishedDate: isoDate.optional(),
  imageUrl: imageUrlField.transform(() => undefined),
});

/**
 * POST /posts — JSON, or multipart with the same payload as a JSON string in
 * the `post` field plus an optional `image` file. `type` defaults to `story`
 * (the original shape) so the current web app keeps working.
 */
export const createPostBodySchema = z.preprocess(
  (v) =>
    v && typeof v === 'object' && !Array.isArray(v) && (v as { type?: unknown }).type === undefined
      ? { ...(v as object), type: 'story' }
      : v,
  z.discriminatedUnion('type', [storyBody, statusBody]),
);

/**
 * PATCH /posts/:id — every field optional. `type` is immutable; per-type
 * rules (story needs a title, status description ≤ 5000) run in the service.
 * `imageUrl: null` removes the image.
 */
export const updatePostBodySchema = z
  .object({
    title: z.preprocess(
      emptyToNull,
      z.string().trim().max(POST_LIMITS.titleMax).nullable().optional(),
    ),
    description: z.string().trim().min(1).max(POST_LIMITS.storyDescriptionMax).optional(),
    publishedDate: isoDate.optional(),
    visibility: visibility.optional(),
    imageUrl: imageUrlField.transform((v) => (v === undefined ? undefined : null)),
    type: z.unknown().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.type !== undefined) {
      ctx.addIssue({ code: 'custom', path: ['type'], message: 'A post type cannot be changed' });
    }
  })
  .transform(({ type: _type, ...rest }) => rest)
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: 'At least one field is required',
  });

export const postIdParamSchema = z.object({
  id: z.coerce.number().int().positive('Post id must be a positive integer'),
});

export const commentIdParamSchema = z.object({
  id: z.coerce.number().int().positive('Post id must be a positive integer'),
  commentId: z.coerce.number().int().positive('Comment id must be a positive integer'),
});

export const reportIdParamSchema = z.object({
  reportId: z.coerce.number().int().positive('Report id must be a positive integer'),
});

const commentText = z.string().trim().min(1).max(POST_LIMITS.commentMax);

/** PATCH /posts/:id/comments/:commentId and POST .../replies */
export const commentBodySchema = z.object({ comment: commentText });

/** POST /posts/:id/comments — `parentId` makes it a reply. */
export const createCommentBodySchema = z.object({
  comment: commentText,
  parentId: z.coerce.number().int().positive().optional(),
});

/** GET /posts/:id/comments/:commentId/replies, GET /posts/saved */
export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

/** GET /posts?page=&limit=&userId=&type=&feed=&source= */
export const listPostsQuerySchema = paginationQuerySchema.extend({
  userId: z.coerce.number().int().positive().optional(),
  type: z.enum(POST_TYPES).optional(),
  feed: z.enum(['all', 'friends']).default('all'),
  source: z.enum(POST_SOURCES).optional(),
});

/** GET /admin/posts — the admin manager; posts by ANY admin account. */
export const adminPostsQuerySchema = paginationQuerySchema.extend({
  type: z.enum(POST_TYPES).optional(),
  source: z.enum(POST_SOURCES).optional(),
});

/** GET /posts/:id/comments?page=&limit=&sort= */
export const listCommentsQuerySchema = paginationQuerySchema.extend({
  sort: z.enum(COMMENT_SORTS).default('oldest'),
});

/** POST /posts/:id/report */
export const reportBodySchema = z.object({
  reason: z.enum(REPORT_REASONS),
  note: z.preprocess(
    emptyToNull,
    z.string().trim().max(POST_LIMITS.reportNoteMax).nullable().optional(),
  ),
});

/** GET /posts/reports (admin) */
export const listReportsQuerySchema = paginationQuerySchema.extend({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(REPORT_STATUSES).optional(),
});

/** PATCH /posts/reports/:reportId (admin) */
export const reportStatusBodySchema = z.object({ status: z.enum(REPORT_STATUSES) });

export type CreatePostBody = z.infer<typeof createPostBodySchema>;
export type UpdatePostBody = z.infer<typeof updatePostBodySchema>;
export type CommentBody = z.infer<typeof commentBodySchema>;
export type CreateCommentBody = z.infer<typeof createCommentBodySchema>;
export type PaginationQuery = z.infer<typeof paginationQuerySchema>;
export type ListPostsQuery = z.infer<typeof listPostsQuerySchema>;
export type AdminPostsQuery = z.infer<typeof adminPostsQuerySchema>;
export type ListCommentsQuery = z.infer<typeof listCommentsQuerySchema>;
export type ReportBody = z.infer<typeof reportBodySchema>;
export type ListReportsQuery = z.infer<typeof listReportsQuerySchema>;
