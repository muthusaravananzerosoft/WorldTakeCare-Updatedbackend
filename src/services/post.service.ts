import { randomUUID } from 'node:crypto';
import { open, readFile, unlink } from 'node:fs/promises';
import { USER_ROLES } from '../common/constants/auth.constants.js';
import { ERROR_CODES } from '../common/constants/error-codes.constants.js';
import { HTTP_STATUS } from '../common/constants/http-status.constants.js';
import { AppError } from '../common/errors/app-error.js';
import type {
  CommentRecord,
  CommentResult,
  CommentSort,
  CreatePostRequest,
  PostListFilters,
  PostRecord,
  PostResult,
  PostViewer,
  ReportReason,
  ReportStatus,
  UpdatePostInput,
} from '../entities/post.types.js';
import { POST_LIMITS } from '../entities/post.types.js';
import type { RealtimeNotifier } from '../entities/realtime.types.js';
import { localDiskStorage } from '../integrations/storage/local-disk-storage.js';
import type { MediaStorage } from '../integrations/storage/media-storage.interface.js';
import type { AuthUser } from '../middleware/auth.middleware.js';
import { POST_EVENTS } from '../realtime/events.js';
import { realtimeGateway } from '../realtime/gateway.js';
import type { Page, PageRequest } from '../repositories/repository.interface.js';
import {
  commentRepository,
  postRepository,
  type CommentRepository,
  type PostRepository,
} from '../repositories/post.repository.js';

export interface PostServiceDeps {
  posts: PostRepository;
  comments: CommentRepository;
  storage?: MediaStorage;
  notifier?: RealtimeNotifier;
  now?: () => Date;
  /** Replies embedded under each top-level comment in the comments list. */
  replyPreviewCount?: number;
}

type Requester = Pick<AuthUser, 'id' | 'role'>;

/** Average adult reading speed used for the auto reading-time estimate. */
const WORDS_PER_MINUTE = 200;

export function readingTimeMinutes(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / WORDS_PER_MINUTE));
}

export const DELETED_COMMENT_TEXT = 'This comment was deleted.';
export const POST_IMAGE_MAX_BYTES = 15 * 1024 * 1024;
export const POST_VIDEO_MAX_BYTES = 200 * 1024 * 1024;
export const POST_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
] as const;
export const POST_VIDEO_MIME_TYPES = ['video/mp4', 'video/quicktime', 'video/webm'] as const;
export const POST_MEDIA_MIME_TYPES = [
  ...POST_IMAGE_MIME_TYPES,
  ...POST_VIDEO_MIME_TYPES,
] as const;

/** Real image signatures — the declared MIME/extension is never trusted. */
const POST_IMAGE_MAGIC: {
  mime: string;
  ext: string;
  mediaType: 'image' | 'video';
  test: (b: Buffer) => boolean;
}[] = [
  {
    mime: 'image/jpeg',
    ext: 'jpg',
    mediaType: 'image',
    test: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  },
  {
    mime: 'image/png',
    ext: 'png',
    mediaType: 'image',
    test: (b) =>
      b.length > 8 && b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a,
  },
  {
    mime: 'image/gif',
    ext: 'gif',
    mediaType: 'image',
    test: (b) => b.length > 6 && ['GIF87a', 'GIF89a'].includes(b.toString('ascii', 0, 6)),
  },
  {
    mime: 'image/webp',
    ext: 'webp',
    mediaType: 'image',
    test: (b) =>
      b.length > 12 &&
      b.toString('ascii', 0, 4) === 'RIFF' &&
      b.toString('ascii', 8, 12) === 'WEBP',
  },
  {
    // ISO-BMFF: 'ftyp' box at offset 4 with any brand other than QuickTime.
    mime: 'video/mp4',
    ext: 'mp4',
    mediaType: 'video',
    test: (b) =>
      b.length > 12 &&
      b.toString('ascii', 4, 8) === 'ftyp' &&
      b.toString('ascii', 8, 12) !== 'qt  ',
  },
  {
    // QuickTime: ftyp box whose major brand is 'qt  '.
    mime: 'video/quicktime',
    ext: 'mov',
    mediaType: 'video',
    test: (b) =>
      b.length > 12 &&
      b.toString('ascii', 4, 8) === 'ftyp' &&
      b.toString('ascii', 8, 12) === 'qt  ',
  },
  {
    // WebM = EBML header 0x1A45DFA3.
    mime: 'video/webm',
    ext: 'webm',
    mediaType: 'video',
    test: (b) => b.length > 4 && b.readUInt32BE(0) === 0x1a45dfa3,
  },
];

/** Signature checks only need the file head — disk-buffered uploads never load the body into memory. */
const MEDIA_HEAD_BYTES = 64;

/** Bytes to run signature tests on — the buffer for memory uploads, the first bytes of the temp file for disk uploads. */
async function mediaHead(file: Express.Multer.File): Promise<Buffer> {
  if (file.buffer?.length) return file.buffer;
  if (!file.path) return Buffer.alloc(0);
  const handle = await open(file.path, 'r');
  try {
    const head = Buffer.alloc(MEDIA_HEAD_BYTES);
    const { bytesRead } = await handle.read(head, 0, MEDIA_HEAD_BYTES, 0);
    return head.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/**
 * Validates a post media file by content signature: JPG/PNG/GIF/WebP images
 * ≤ 15 MB, MP4/MOV/WebM videos ≤ 200 MB. Returns the verified type — the
 * declared MIME and extension are never trusted.
 */
export async function validatePostMedia(file: Express.Multer.File): Promise<{
  mime: string;
  ext: string;
  mediaType: 'image' | 'video';
}> {
  const head = await mediaHead(file);
  const type = [...POST_IMAGE_MAGIC].find((m) => m.mime === file.mimetype && m.test(head));
  if (!type) {
    throw new AppError(
      HTTP_STATUS.UNSUPPORTED_MEDIA_TYPE,
      ERROR_CODES.UNSUPPORTED_FILE_TYPE,
      'File content is not a valid image (JPG/PNG/GIF/WebP) or video (MP4/MOV/WebM)',
    );
  }
  const limit = type.mediaType === 'video' ? POST_VIDEO_MAX_BYTES : POST_IMAGE_MAX_BYTES;
  if (file.size > limit || (file.buffer?.length ?? 0) > limit) {
    throw new AppError(
      HTTP_STATUS.PAYLOAD_TOO_LARGE,
      ERROR_CODES.PAYLOAD_TOO_LARGE,
      type.mediaType === 'video'
        ? 'Video must be 200 MB or smaller'
        : 'Image must be 15 MB or smaller',
    );
  }
  return { mime: type.mime, ext: type.ext, mediaType: type.mediaType };
}

/** @deprecated Use validatePostMedia — kept for any external callers. */
export const validatePostImage = validatePostMedia;

const pageMeta = (p: Page<unknown>) => ({
  page: p.page,
  limit: p.pageSize,
  total: p.totalItems,
  totalPages: Math.ceil(p.totalItems / p.pageSize),
});

export const viewerOf = (user: Requester | null | undefined): PostViewer => ({
  id: user?.id ?? null,
  isAdmin: user?.role === USER_ROLES.ADMIN,
});

const notFoundPost = () => AppError.notFound('Post not found');
const notFoundComment = () => AppError.notFound('Comment not found');

export function createPostService(deps: PostServiceDeps) {
  const { posts, comments } = deps;
  const storage = deps.storage ?? localDiskStorage;
  const notifier = deps.notifier ?? realtimeGateway;
  const now = deps.now ?? (() => new Date());
  const previewCount = deps.replyPreviewCount ?? 3;

  const canModify = (ownerId: number, requester: Requester) =>
    requester.id === ownerId || requester.role === USER_ROLES.ADMIN;

  /** Never let a realtime hiccup fail a committed write. */
  const push = (userId: number, event: string, payload: unknown) => {
    try {
      notifier.toUser(userId, event, payload);
    } catch {
      // best effort
    }
  };

  const pushCounts = async (ownerId: number, postId: number) => {
    try {
      const [likeCount, commentCount] = await Promise.all([
        posts.likeCount(postId),
        posts.commentCount(postId),
      ]);
      push(ownerId, POST_EVENTS.COUNTS, { postId, likeCount, commentCount });
    } catch {
      // best effort
    }
  };

  const toPostResult = (r: PostRecord, viewer: PostViewer): PostResult => ({
    id: r.id,
    type: r.type,
    visibility: r.visibility,
    source: r.source,
    title: r.title,
    description: r.description,
    imageUrl: r.imageUrl,
    mediaType: r.imageUrl ? r.mediaType : 'image',
    readingTimeMin: r.readingTimeMin,
    publishedDate: r.publishedDate,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    author: r.author,
    commentCount: r.commentCount,
    likeCount: r.likeCount,
    isLiked: r.isLiked,
    isSaved: r.isSaved,
    isOwner: viewer.id === r.userId,
  });

  const toCommentResult = (r: CommentRecord): CommentResult =>
    r.isDeleted
      ? {
          id: r.id,
          postId: r.postId,
          parentId: r.parentId,
          comment: DELETED_COMMENT_TEXT,
          isDeleted: true,
          createdAt: r.createdAt,
          updatedAt: r.updatedAt,
          author: null,
          likeCount: 0,
          isLiked: false,
          replyCount: r.replyCount,
        }
      : {
          id: r.id,
          postId: r.postId,
          parentId: r.parentId,
          comment: r.comment,
          isDeleted: false,
          createdAt: r.createdAt,
          updatedAt: r.updatedAt,
          author: r.author,
          likeCount: r.likeCount,
          isLiked: r.isLiked,
          replyCount: r.replyCount,
        };

  async function requireVisible(id: number, viewer: PostViewer): Promise<PostRecord> {
    const post = await posts.findVisible(id, viewer);
    if (!post) throw notFoundPost();
    return post;
  }

  async function requireOwned(id: number, requester: Requester) {
    const core = await posts.findCore(id);
    if (!core || !canModify(core.userId, requester)) throw notFoundPost();
    return core;
  }

  async function freshPost(id: number, viewer: PostViewer): Promise<PostResult> {
    return toPostResult(await requireVisible(id, viewer), viewer);
  }

  /** Comment on this post that the viewer may see (not soft-deleted). */
  async function requireComment(postId: number, commentId: number, viewer: PostViewer) {
    const c = await comments.findVisible(commentId, viewer);
    if (!c || c.postId !== postId || c.isDeleted) throw notFoundComment();
    return c;
  }

  /** Deletes a file we stored; foreign / legacy URLs are left alone. */
  async function deleteStoredImage(url: string | null) {
    if (!url || !url.startsWith(storage.getUrl(''))) return;
    try {
      await storage.delete(url.slice(storage.getUrl('').length));
    } catch {
      // best effort
    }
  }

  /** Disk-buffered uploads leave a temp file at req.file.path — remove it after storing (a putFile rename already consumed it). */
  async function cleanupTempFile(file: Express.Multer.File | undefined) {
    if (!file?.path) return;
    try {
      await unlink(file.path);
    } catch {
      // already moved or gone — best effort
    }
  }

  async function storeMedia(
    postId: number,
    file: Express.Multer.File,
    type: { mime: string; ext: string; mediaType: 'image' | 'video' },
  ) {
    const folder = type.mediaType === 'video' ? 'post-videos' : 'post-images';
    const key = `${folder}/${postId}/${randomUUID()}.${type.ext}`;
    if (file.buffer?.length || !file.path) {
      const stored = await storage.put(key, file.buffer, type.mime);
      return stored.url;
    }
    if (storage.putFile) {
      const stored = await storage.putFile(key, file.path, type.mime);
      return stored.url;
    }
    // adapter without putFile — fall back to a buffered put
    const stored = await storage.put(key, await readFile(file.path), type.mime);
    return stored.url;
  }

  const today = () => now().toISOString().slice(0, 10);

  async function createPostInner(
    requester: Requester,
    input: CreatePostRequest,
    file?: Express.Multer.File,
  ): Promise<PostResult> {
    const media = file ? await validatePostMedia(file) : null;
    const title = input.title ?? null;
    if (input.type === 'story' && !title)
      throw AppError.badRequest('A story needs a title', { field: 'title' });
    const id = await posts.create(requester.id, {
      type: input.type,
      visibility: input.visibility,
      title,
      description: input.description,
      publishedDate: input.publishedDate ?? today(),
      readingTimeMin: readingTimeMinutes(input.description),
      imageUrl: null,
      // Durable marker so admin-authored posts stay identifiable even if the
      // account's role changes later (author.role alone is not stable).
      source: requester.role === USER_ROLES.ADMIN ? 'admin' : 'app',
    });
    if (file && media) {
      try {
        await posts.setImage(id, await storeMedia(id, file, media), media.mediaType);
      } catch (error) {
        await posts.delete(id);
        throw error;
      }
    }
    return freshPost(id, viewerOf(requester));
  }

  return {
    async create(
      requester: Requester,
      input: CreatePostRequest,
      file?: Express.Multer.File,
    ): Promise<PostResult> {
      try {
        return await createPostInner(requester, input, file);
      } finally {
        await cleanupTempFile(file);
      }
    },

    async list(
      requester: Requester | null | undefined,
      filters: Omit<PostListFilters, 'savedBy'>,
      request: PageRequest,
    ) {
      const viewer = viewerOf(requester);
      if (filters.feed === 'friends' && viewer.id === null) throw AppError.unauthorized();
      const result = await posts.findPage(viewer, filters, request);
      return { posts: result.items.map((p) => toPostResult(p, viewer)), ...pageMeta(result) };
    },

    async listSaved(requester: Requester, request: PageRequest) {
      // Saved list follows the normal visibility rules for the saver (a post
      // that became private / blocked drops out) — admins see only their own saves too.
      const viewer: PostViewer = { id: requester.id, isAdmin: false };
      const result = await posts.findPage(viewer, { savedBy: requester.id }, request);
      return { posts: result.items.map((p) => toPostResult(p, viewer)), ...pageMeta(result) };
    },

    async getById(id: number, requester?: Requester | null): Promise<PostResult> {
      return freshPost(id, viewerOf(requester));
    },

    async update(id: number, requester: Requester, input: UpdatePostInput): Promise<PostResult> {
      const core = await requireOwned(id, requester);
      if (core.type === 'story' && input.title === null) {
        throw AppError.badRequest('A story needs a title', { field: 'title' });
      }
      if (
        core.type === 'status' &&
        input.description !== undefined &&
        input.description.length > POST_LIMITS.statusDescriptionMax
      ) {
        throw AppError.badRequest(
          `A status can be at most ${POST_LIMITS.statusDescriptionMax} characters`,
          { field: 'description' },
        );
      }
      const { imageUrl, ...fields } = input;
      await posts.update(id, {
        ...fields,
        ...(input.description !== undefined
          ? { readingTimeMin: readingTimeMinutes(input.description) }
          : {}),
      });
      if (imageUrl === null && core.imageUrl) {
        await posts.setImage(id, null);
        await deleteStoredImage(core.imageUrl);
      }
      return freshPost(id, viewerOf(requester));
    },

    async delete(id: number, requester: Requester): Promise<void> {
      const core = await requireOwned(id, requester);
      await posts.delete(id);
      await deleteStoredImage(core.imageUrl);
    },

    async setImage(
      id: number,
      requester: Requester,
      file: Express.Multer.File | undefined,
      expectedType?: 'image' | 'video',
    ): Promise<PostResult> {
      if (!file)
        throw AppError.badRequest(
          expectedType === 'image'
            ? 'An image file is required (multipart field "photo")'
            : expectedType === 'video'
              ? 'A video file is required (multipart field "video")'
              : 'An image or video file is required (multipart field "image" or "video")',
        );
      try {
        const core = await requireOwned(id, requester);
        const type = await validatePostMedia(file);
        if (expectedType && type.mediaType !== expectedType) {
          throw new AppError(
            HTTP_STATUS.UNSUPPORTED_MEDIA_TYPE,
            ERROR_CODES.UNSUPPORTED_FILE_TYPE,
            expectedType === 'image'
              ? 'Images only — upload videos via POST /posts/{id}/video'
              : 'Videos only — upload images via POST /posts/{id}/photo',
          );
        }
        const url = await storeMedia(id, file, type);
        await posts.setImage(id, url, type.mediaType);
        await deleteStoredImage(core.imageUrl);
        return freshPost(id, viewerOf(requester));
      } finally {
        await cleanupTempFile(file);
      }
    },

    async removeImage(id: number, requester: Requester): Promise<PostResult> {
      const core = await requireOwned(id, requester);
      if (core.imageUrl) {
        await posts.setImage(id, null);
        await deleteStoredImage(core.imageUrl);
      }
      return freshPost(id, viewerOf(requester));
    },

    async like(id: number, requester: Requester) {
      const post = await requireVisible(id, viewerOf(requester));
      const added = await posts.like(id, requester.id);
      const likeCount = await posts.likeCount(id);
      if (added && post.userId !== requester.id) {
        const liker = await posts.findAuthor(requester.id);
        push(post.userId, POST_EVENTS.LIKED, { postId: id, user: liker, likeCount });
        await pushCounts(post.userId, id);
      }
      return { isLiked: true, likeCount };
    },

    async unlike(id: number, requester: Requester) {
      const post = await requireVisible(id, viewerOf(requester));
      const removed = await posts.unlike(id, requester.id);
      const likeCount = await posts.likeCount(id);
      if (removed && post.userId !== requester.id) await pushCounts(post.userId, id);
      return { isLiked: false, likeCount };
    },

    async save(id: number, requester: Requester) {
      await requireVisible(id, viewerOf(requester));
      await posts.save(id, requester.id);
      return { isSaved: true };
    },

    async unsave(id: number, requester: Requester) {
      // Un-saving never needs visibility — let people clean up posts they can no longer see.
      const core = await posts.findCore(id);
      if (!core) throw notFoundPost();
      await posts.unsave(id, requester.id);
      return { isSaved: false };
    },

    async report(
      id: number,
      requester: Requester,
      input: { reason: ReportReason; note?: string | null | undefined },
    ) {
      const post = await requireVisible(id, viewerOf(requester));
      if (post.userId === requester.id)
        throw AppError.badRequest('You cannot report your own post');
      const reportId = await posts.report(id, requester.id, input.reason, input.note ?? null);
      if (reportId === null) {
        throw new AppError(
          HTTP_STATUS.CONFLICT,
          ERROR_CODES.ALREADY_REPORTED,
          'You have already reported this post',
        );
      }
      return {
        id: reportId,
        postId: id,
        reason: input.reason,
        note: input.note ?? null,
        status: 'open' as const,
      };
    },

    async listReports(status: ReportStatus | undefined, request: PageRequest) {
      const result = await posts.listReports(status, request);
      return { reports: result.items, ...pageMeta(result) };
    },

    async updateReportStatus(reportId: number, status: ReportStatus, admin: Requester) {
      const report = await posts.setReportStatus(reportId, status, admin.id);
      if (!report) throw AppError.notFound('Report not found');
      return report;
    },

    async addComment(
      postId: number,
      requester: Requester,
      comment: string,
      parentId?: number | null,
    ): Promise<CommentResult> {
      const viewer = viewerOf(requester);
      const post = await requireVisible(postId, viewer);
      let topId: number | null = null;
      let target: CommentRecord | null = null;
      if (parentId) {
        target = await requireComment(postId, parentId, viewer);
        // One level only: a reply to a reply attaches to its top-level parent.
        topId = target.parentId ?? target.id;
        if (target.parentId !== null) await requireComment(postId, target.parentId, viewer);
      }
      const id = await comments.create(postId, requester.id, comment, topId);
      const created = await comments.findById(id);
      if (!created) throw notFoundComment();
      const result = toCommentResult(created);

      const targetOwner = target && target.userId !== requester.id ? target.userId : null;
      if (targetOwner !== null && target) {
        push(targetOwner, POST_EVENTS.COMMENT_REPLIED, {
          postId,
          parentId: topId,
          inReplyTo: target.id,
          comment: result,
        });
      }
      if (post.userId !== requester.id && post.userId !== targetOwner) {
        push(post.userId, POST_EVENTS.COMMENTED, { postId, comment: result });
      }
      if (post.userId !== requester.id) await pushCounts(post.userId, postId);
      return result;
    },

    async listComments(
      postId: number,
      requester: Requester | null | undefined,
      sort: CommentSort,
      request: PageRequest,
    ) {
      const viewer = viewerOf(requester);
      await requireVisible(postId, viewer);
      const result = await comments.findTopLevelPage(postId, viewer, sort, request);
      const withReplies = result.items.filter((c) => c.replyCount > 0).map((c) => c.id);
      const previews = await comments.findReplyPreviews(withReplies, viewer, previewCount);
      const byParent = new Map<number, CommentResult[]>();
      for (const reply of previews) {
        const list = byParent.get(reply.parentId ?? 0) ?? [];
        list.push(toCommentResult(reply));
        byParent.set(reply.parentId ?? 0, list);
      }
      return {
        comments: result.items.map((c) => ({
          ...toCommentResult(c),
          replies: byParent.get(c.id) ?? [],
        })),
        ...pageMeta(result),
      };
    },

    async listReplies(
      postId: number,
      commentId: number,
      requester: Requester | null | undefined,
      request: PageRequest,
    ) {
      const viewer = viewerOf(requester);
      await requireVisible(postId, viewer);
      const parent = await comments.findVisible(commentId, viewer);
      if (!parent || parent.postId !== postId) throw notFoundComment();
      const topId = parent.parentId ?? parent.id;
      const result = await comments.findRepliesPage(topId, viewer, request);
      return { replies: result.items.map(toCommentResult), ...pageMeta(result) };
    },

    async updateComment(
      postId: number,
      commentId: number,
      requester: Requester,
      comment: string,
    ): Promise<CommentResult> {
      await requireVisible(postId, viewerOf(requester));
      const existing = await comments.findById(commentId);
      if (!existing || existing.postId !== postId || existing.isDeleted) throw notFoundComment();
      if (!canModify(existing.userId, requester)) throw notFoundComment();
      await comments.update(commentId, comment);
      const updated = await comments.findById(commentId);
      if (!updated) throw notFoundComment();
      return toCommentResult(updated);
    },

    /**
     * Delete rule: a top-level comment that still has replies is soft-deleted
     * (text blanked, shown as "This comment was deleted.", replies kept);
     * otherwise it is removed. Deleting the last reply of a soft-deleted
     * parent removes the parent too.
     */
    async deleteComment(postId: number, commentId: number, requester: Requester): Promise<void> {
      const existing = await comments.findById(commentId);
      if (!existing || existing.postId !== postId || existing.isDeleted) throw notFoundComment();
      if (!canModify(existing.userId, requester)) throw notFoundComment();
      if (existing.parentId === null) {
        if ((await comments.replyCount(existing.id)) > 0) await comments.softDelete(existing.id);
        else await comments.delete(existing.id);
      } else {
        await comments.delete(existing.id);
        const parent = await comments.findById(existing.parentId);
        if (parent?.isDeleted && (await comments.replyCount(parent.id)) === 0)
          await comments.delete(parent.id);
      }
      const core = await posts.findCore(postId);
      if (core) await pushCounts(core.userId, postId);
    },

    async likeComment(postId: number, commentId: number, requester: Requester) {
      const viewer = viewerOf(requester);
      await requireVisible(postId, viewer);
      const target = await requireComment(postId, commentId, viewer);
      const added = await comments.like(commentId, requester.id);
      const likeCount = await comments.likeCount(commentId);
      if (added && target.userId !== requester.id) {
        const liker = await posts.findAuthor(requester.id);
        push(target.userId, POST_EVENTS.COMMENT_LIKED, {
          postId,
          commentId,
          user: liker,
          likeCount,
        });
      }
      return { isLiked: true, likeCount };
    },

    async unlikeComment(postId: number, commentId: number, requester: Requester) {
      const viewer = viewerOf(requester);
      await requireVisible(postId, viewer);
      await requireComment(postId, commentId, viewer);
      await comments.unlike(commentId, requester.id);
      return { isLiked: false, likeCount: await comments.likeCount(commentId) };
    },
  };
}

export type PostService = ReturnType<typeof createPostService>;

export const postService = createPostService({
  posts: postRepository,
  comments: commentRepository,
});
