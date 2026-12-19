import type {
  CommentRecord,
  PostAuthor,
  PostCore,
  PostListFilters,
  PostRecord,
  PostReportRecord,
  PostSource,
  PostViewer,
  ReportReason,
  ReportStatus,
  UpdatePostInput,
} from '../../src/entities/post.types.js';
import type { MediaStorage } from '../../src/integrations/storage/media-storage.interface.js';
import type {
  CommentRepository,
  CreatePostData,
  PostRepository,
} from '../../src/repositories/post.repository.js';
import type { PageRequest } from '../../src/repositories/repository.interface.js';

/**
 * In-memory posts world that mirrors the SQL rules in post.repository.ts
 * (visibility, blocks either way, inactive authors, friendships) so service
 * tests exercise real behaviour rather than mocked return values.
 */
interface PostRow {
  id: number;
  userId: number;
  type: PostRecord['type'];
  visibility: PostRecord['visibility'];
  source: PostSource;
  title: string | null;
  description: string;
  imageUrl: string | null;
  mediaType: 'image' | 'video';
  publishedDate: string;
  readingTimeMin: number;
  createdAt: number;
}

interface CommentRow {
  id: number;
  postId: number;
  parentId: number | null;
  userId: number;
  comment: string;
  deleted: boolean;
  createdAt: number;
}

export function createPostWorld() {
  const users = new Map<number, { active: boolean; role: PostAuthor['role'] }>();
  const friendships = new Set<string>();
  const blocks = new Set<string>();
  const posts = new Map<number, PostRow>();
  const comments = new Map<number, CommentRow>();
  const postLikes = new Set<string>();
  const commentLikes = new Set<string>();
  const saves = new Map<string, number>();
  const reports: {
    id: number;
    postId: number;
    reporterId: number;
    reason: ReportReason;
    note: string | null;
    status: ReportStatus;
    reviewedBy: number | null;
  }[] = [];
  let seq = 1;
  let clock = 1;

  const pair = (a: number, b: number) => `${Math.min(a, b)}:${Math.max(a, b)}`;
  const k = (a: number, b: number) => `${a}:${b}`;
  const blocked = (a: number, b: number) => blocks.has(k(a, b)) || blocks.has(k(b, a));
  const author = (id: number): PostAuthor => ({
    id,
    firstName: `User${id}`,
    lastName: null,
    username: `user${id}`,
    role: users.get(id)?.role ?? 'member',
    profileImage: null,
  });

  function canSee(p: PostRow, viewer: PostViewer): boolean {
    if (viewer.isAdmin) return true;
    const active = users.get(p.userId)?.active ?? false;
    if (viewer.id === null) return p.visibility === 'public' && active;
    if (p.userId === viewer.id) return true;
    if (!active || blocked(viewer.id, p.userId)) return false;
    return (
      p.visibility === 'public' ||
      (p.visibility === 'friends' && friendships.has(pair(p.userId, viewer.id)))
    );
  }

  const commentVisible = (c: CommentRow, viewer: PostViewer) =>
    viewer.isAdmin || viewer.id === null || !blocked(viewer.id, c.userId);

  const replyCount = (id: number) =>
    [...comments.values()].filter((c) => c.parentId === id && !c.deleted).length;

  function toRecord(p: PostRow, viewer: PostViewer): PostRecord {
    const v = viewer.id ?? 0;
    return {
      id: p.id,
      userId: p.userId,
      type: p.type,
      visibility: p.visibility,
      source: p.source,
      title: p.title,
      description: p.description,
      imageUrl: p.imageUrl,
      mediaType: p.mediaType,
      publishedDate: p.publishedDate,
      readingTimeMin: p.readingTimeMin,
      createdAt: new Date(p.createdAt * 1000).toISOString(),
      updatedAt: new Date(p.createdAt * 1000).toISOString(),
      author: author(p.userId),
      commentCount: [...comments.values()].filter((c) => c.postId === p.id && !c.deleted).length,
      likeCount: [...postLikes].filter((x) => x.startsWith(`${p.id}:`)).length,
      isLiked: postLikes.has(k(p.id, v)),
      isSaved: saves.has(k(v, p.id)),
    };
  }

  function toComment(c: CommentRow, viewer: PostViewer): CommentRecord {
    return {
      id: c.id,
      postId: c.postId,
      parentId: c.parentId,
      userId: c.userId,
      comment: c.comment,
      isDeleted: c.deleted,
      createdAt: new Date(c.createdAt * 1000).toISOString(),
      updatedAt: new Date(c.createdAt * 1000).toISOString(),
      author: author(c.userId),
      likeCount: [...commentLikes].filter((x) => x.startsWith(`${c.id}:`)).length,
      isLiked: commentLikes.has(k(c.id, viewer.id ?? 0)),
      replyCount: replyCount(c.id),
    };
  }

  const pageOf = <T>(all: T[], { page, pageSize }: PageRequest) => ({
    items: all.slice((page - 1) * pageSize, page * pageSize),
    page,
    pageSize,
    totalItems: all.length,
  });

  const postRepo: PostRepository = {
    async create(userId, data: CreatePostData) {
      const id = seq++;
      posts.set(id, { id, userId, ...data, mediaType: 'image', createdAt: clock++ });
      return id;
    },
    async findCore(id) {
      const p = posts.get(id);
      return p
        ? ({
            id: p.id,
            userId: p.userId,
            type: p.type,
            visibility: p.visibility,
            imageUrl: p.imageUrl,
            mediaType: p.mediaType,
          } satisfies PostCore)
        : null;
    },
    async findVisible(id, viewer) {
      const p = posts.get(id);
      return p && canSee(p, viewer) ? toRecord(p, viewer) : null;
    },
    async findPage(viewer, filters: PostListFilters, request) {
      let list = [...posts.values()].filter((p) => canSee(p, viewer));
      if (filters.userId !== undefined) list = list.filter((p) => p.userId === filters.userId);
      if (filters.type) list = list.filter((p) => p.type === filters.type);
      if (filters.source) list = list.filter((p) => p.source === filters.source);
      if (filters.authorRole) {
        list = list.filter((p) => author(p.userId).role === filters.authorRole);
      }
      if (filters.feed === 'friends' && viewer.id !== null) {
        list = list.filter(
          (p) => p.userId !== viewer.id && friendships.has(pair(p.userId, viewer.id!)),
        );
      }
      if (filters.savedBy !== undefined) {
        list = list
          .filter((p) => saves.has(k(filters.savedBy!, p.id)))
          .sort(
            (a, b) => saves.get(k(filters.savedBy!, b.id))! - saves.get(k(filters.savedBy!, a.id))!,
          );
      } else list.sort((a, b) => b.createdAt - a.createdAt);
      return pageOf(
        list.map((p) => toRecord(p, viewer)),
        request,
      );
    },
    async update(id, fields: UpdatePostInput & { readingTimeMin?: number }) {
      const p = posts.get(id);
      if (!p) return;
      for (const [key, value] of Object.entries(fields)) {
        if (value !== undefined) (p as unknown as Record<string, unknown>)[key] = value;
      }
    },
    async setImage(id, imageUrl, mediaType = 'image') {
      const p = posts.get(id);
      if (p) {
        p.imageUrl = imageUrl;
        p.mediaType = mediaType;
      }
    },
    async delete(id) {
      for (const c of [...comments.values()]) if (c.postId === id) comments.delete(c.id);
      return posts.delete(id);
    },
    async findAuthor(userId) {
      return users.has(userId) ? author(userId) : null;
    },
    async like(postId, userId) {
      if (postLikes.has(k(postId, userId))) return false;
      postLikes.add(k(postId, userId));
      return true;
    },
    async unlike(postId, userId) {
      return postLikes.delete(k(postId, userId));
    },
    async likeCount(postId) {
      return [...postLikes].filter((x) => x.startsWith(`${postId}:`)).length;
    },
    async commentCount(postId) {
      return [...comments.values()].filter((c) => c.postId === postId && !c.deleted).length;
    },
    async save(postId, userId) {
      if (saves.has(k(userId, postId))) return false;
      saves.set(k(userId, postId), clock++);
      return true;
    },
    async unsave(postId, userId) {
      return saves.delete(k(userId, postId));
    },
    async report(postId, userId, reason, note) {
      if (reports.some((r) => r.postId === postId && r.reporterId === userId)) return null;
      const id = reports.length + 1;
      reports.push({
        id,
        postId,
        reporterId: userId,
        reason,
        note,
        status: 'open',
        reviewedBy: null,
      });
      return id;
    },
    async listReports(status, request) {
      const list = reports.filter((r) => !status || r.status === status).map(toReport);
      return pageOf(list, request);
    },
    async setReportStatus(reportId, status, adminId) {
      const r = reports.find((x) => x.id === reportId);
      if (!r) return null;
      r.status = status;
      r.reviewedBy = adminId;
      return toReport(r);
    },
  };

  function toReport(r: (typeof reports)[number]): PostReportRecord {
    return {
      ...r,
      reviewedAt: r.reviewedBy ? new Date().toISOString() : null,
      createdAt: new Date().toISOString(),
      reporter: { id: r.reporterId, firstName: null, lastName: null },
      post: { id: r.postId, userId: posts.get(r.postId)?.userId ?? 0, title: null, excerpt: '' },
    };
  }

  const commentRepo: CommentRepository = {
    async create(postId, userId, comment, parentId) {
      const id = seq++;
      comments.set(id, {
        id,
        postId,
        parentId,
        userId,
        comment,
        deleted: false,
        createdAt: clock++,
      });
      return id;
    },
    async findById(id) {
      const c = comments.get(id);
      return c ? toComment(c, { id: null, isAdmin: false }) : null;
    },
    async findVisible(id, viewer) {
      const c = comments.get(id);
      return c && commentVisible(c, viewer) ? toComment(c, viewer) : null;
    },
    async findTopLevelPage(postId, viewer, sort, request) {
      const list = [...comments.values()]
        .filter((c) => c.postId === postId && c.parentId === null && commentVisible(c, viewer))
        .sort((a, b) =>
          sort === 'newest' ? b.createdAt - a.createdAt : a.createdAt - b.createdAt,
        );
      return pageOf(
        list.map((c) => toComment(c, viewer)),
        request,
      );
    },
    async findReplyPreviews(parentIds, viewer, perParent) {
      return parentIds.flatMap((pid) =>
        [...comments.values()]
          .filter((c) => c.parentId === pid && !c.deleted && commentVisible(c, viewer))
          .sort((a, b) => a.createdAt - b.createdAt)
          .slice(0, perParent)
          .map((c) => toComment(c, viewer)),
      );
    },
    async findRepliesPage(parentId, viewer, request) {
      const list = [...comments.values()]
        .filter((c) => c.parentId === parentId && !c.deleted && commentVisible(c, viewer))
        .sort((a, b) => a.createdAt - b.createdAt);
      return pageOf(
        list.map((c) => toComment(c, viewer)),
        request,
      );
    },
    async update(id, comment) {
      const c = comments.get(id);
      if (c) c.comment = comment;
    },
    async delete(id) {
      for (const c of [...comments.values()]) if (c.parentId === id) comments.delete(c.id);
      return comments.delete(id);
    },
    async softDelete(id) {
      const c = comments.get(id);
      if (c) {
        c.deleted = true;
        c.comment = '';
      }
    },
    async replyCount(parentId) {
      return replyCount(parentId);
    },
    async like(commentId, userId) {
      if (commentLikes.has(k(commentId, userId))) return false;
      commentLikes.add(k(commentId, userId));
      return true;
    },
    async unlike(commentId, userId) {
      return commentLikes.delete(k(commentId, userId));
    },
    async likeCount(commentId) {
      return [...commentLikes].filter((x) => x.startsWith(`${commentId}:`)).length;
    },
  };

  const stored = new Map<string, Buffer>();
  const deletedKeys: string[] = [];
  const storage: MediaStorage = {
    async put(key, data, contentType) {
      stored.set(key, data);
      return { key, url: `https://api.test/uploads/${key}`, contentType, sizeBytes: data.length };
    },
    async delete(key) {
      deletedKeys.push(key);
      stored.delete(key);
    },
    getUrl(key) {
      return `https://api.test/uploads/${key}`;
    },
  };

  const pushed: { userId: number; event: string; payload: unknown }[] = [];
  const notifier = {
    toUser(userId: number, event: string, payload: unknown) {
      pushed.push({ userId, event, payload });
    },
    toUserExcept() {},
    toSocket() {},
  };

  return {
    postRepo,
    commentRepo,
    storage,
    notifier,
    pushed,
    stored,
    deletedKeys,
    posts,
    comments,
    addUser(id: number, opts: { active?: boolean; role?: PostAuthor['role'] } = {}) {
      users.set(id, { active: opts.active ?? true, role: opts.role ?? 'member' });
    },
    befriend(a: number, b: number) {
      friendships.add(pair(a, b));
    },
    block(blocker: number, blockedId: number) {
      blocks.add(k(blocker, blockedId));
    },
  };
}

/** Minimal multer file for upload tests. */
export function fakeFile(
  kind: 'png' | 'gif' | 'jpg' | 'text' | 'mp4' | 'mov' | 'webm' | 'fakevideo',
  size?: number,
): Express.Multer.File {
  const heads: Record<string, [string, Buffer]> = {
    png: ['image/png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])],
    gif: ['image/gif', Buffer.from('GIF89a......', 'ascii')],
    jpg: ['image/jpeg', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0])],
    text: ['image/png', Buffer.from('<?php echo 1; ?>', 'ascii')],
    // '....ftypisom....' — ISO-BMFF mp4 signature
    mp4: ['video/mp4', Buffer.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0])],
    // '....ftypqt  ....' — QuickTime signature
    mov: ['video/quicktime', Buffer.from([0, 0, 0, 20, 0x66, 0x74, 0x79, 0x70, 0x71, 0x74, 0x20, 0x20, 0, 0, 0, 0])],
    // EBML header — WebM signature
    webm: ['video/webm', Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])],
    // declared video/mp4 but actually a script — must be rejected by signature
    fakevideo: ['video/mp4', Buffer.from('<?php echo 1; ?>', 'ascii')],
  };
  const [mimetype, head] = heads[kind]!;
  const buffer = size ? Buffer.concat([head, Buffer.alloc(Math.max(0, size - head.length))]) : head;
  return {
    fieldname: kind === 'mp4' || kind === 'mov' || kind === 'webm' ? 'video' : 'image',
    originalname: `x.${kind === 'fakevideo' ? 'mp4' : kind}`,
    encoding: '7bit',
    mimetype,
    size: buffer.length,
    buffer,
  } as Express.Multer.File;
}
