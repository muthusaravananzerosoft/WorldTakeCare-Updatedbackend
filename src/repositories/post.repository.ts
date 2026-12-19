import { databaseClient } from '../database/client.js';
import type {
  CommentRecord,
  CommentSort,
  CreatePostInput,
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
} from '../entities/post.types.js';
import type { Page, PageRequest } from './repository.interface.js';

/**
 * Posts v2 persistence. Every read that a non-admin can reach goes through
 * `visibleTo()` so visibility (public / friends / private), blocks (either
 * way) and inactive authors are enforced in ONE place, in SQL.
 */

export interface CreatePostData extends CreatePostInput {
  readingTimeMin: number;
  imageUrl: string | null;
  source: PostSource;
}

export interface PostRepository {
  create(userId: number, data: CreatePostData): Promise<number>;
  /** Raw row (no visibility rules) — ownership checks and image cleanup. */
  findCore(id: number): Promise<PostCore | null>;
  /** Full card if `viewer` may see it, else null. */
  findVisible(id: number, viewer: PostViewer): Promise<PostRecord | null>;
  findPage(
    viewer: PostViewer,
    filters: PostListFilters,
    request: PageRequest,
  ): Promise<Page<PostRecord>>;
  update(id: number, fields: UpdatePostInput & { readingTimeMin?: number }): Promise<void>;
  /** Sets the media URL (null clears it) and whether it is an image or video. */
  setImage(id: number, imageUrl: string | null, mediaType?: 'image' | 'video'): Promise<void>;
  delete(id: number): Promise<boolean>;
  findAuthor(userId: number): Promise<PostAuthor | null>;
  /** True when a like row was inserted (false = already liked). */
  like(postId: number, userId: number): Promise<boolean>;
  unlike(postId: number, userId: number): Promise<boolean>;
  likeCount(postId: number): Promise<number>;
  commentCount(postId: number): Promise<number>;
  save(postId: number, userId: number): Promise<boolean>;
  unsave(postId: number, userId: number): Promise<boolean>;
  /** Report id, or null when this user already reported the post. */
  report(
    postId: number,
    userId: number,
    reason: ReportReason,
    note: string | null,
  ): Promise<number | null>;
  listReports(
    status: ReportStatus | undefined,
    request: PageRequest,
  ): Promise<Page<PostReportRecord>>;
  setReportStatus(
    reportId: number,
    status: ReportStatus,
    adminId: number,
  ): Promise<PostReportRecord | null>;
}

export interface CommentRepository {
  create(postId: number, userId: number, comment: string, parentId: number | null): Promise<number>;
  /** Raw row (no block rules). */
  findById(id: number): Promise<CommentRecord | null>;
  /** Comment if the viewer may see its author (no block either way), else null. */
  findVisible(id: number, viewer: PostViewer): Promise<CommentRecord | null>;
  findTopLevelPage(
    postId: number,
    viewer: PostViewer,
    sort: CommentSort,
    request: PageRequest,
  ): Promise<Page<CommentRecord>>;
  /** First `perParent` replies (oldest first) of each parent. */
  findReplyPreviews(
    parentIds: number[],
    viewer: PostViewer,
    perParent: number,
  ): Promise<CommentRecord[]>;
  findRepliesPage(
    parentId: number,
    viewer: PostViewer,
    request: PageRequest,
  ): Promise<Page<CommentRecord>>;
  update(id: number, comment: string): Promise<void>;
  /** Hard delete (replies cascade). */
  delete(id: number): Promise<boolean>;
  /** Keep the row (it has replies) but blank the text. */
  softDelete(id: number): Promise<void>;
  replyCount(parentId: number): Promise<number>;
  like(commentId: number, userId: number): Promise<boolean>;
  unlike(commentId: number, userId: number): Promise<boolean>;
  likeCount(commentId: number): Promise<number>;
}

const ACTIVE_AUTHOR = 'u.active = 1 AND u.isdel = 0 AND u.suspend = 0';

const AUTHOR_COLUMNS = `u.fname, u.lname, u.username, u.role AS author_role, u.roles AS author_roles,
    COALESCE(gp.profile_image_url, u.profile_img) AS author_image`;

const AUTHOR_JOINS = (alias: string) => `LEFT JOIN \`user\` u ON u.use_id = ${alias}.user_id
  LEFT JOIN guide_profiles gp ON gp.user_id = u.use_id AND gp.profile_status = 'published'`;

const blockSql = (column: string) =>
  `NOT EXISTS (SELECT 1 FROM user_blocks b
     WHERE (b.blocker_id = ? AND b.blocked_id = ${column}) OR (b.blocker_id = ${column} AND b.blocked_id = ?))`;

/** Visibility rule for alias `p` + author `u`. */
export function visibleTo(viewer: PostViewer): { sql: string; params: unknown[] } {
  if (viewer.isAdmin) return { sql: '1 = 1', params: [] };
  if (viewer.id === null)
    return { sql: `(p.visibility = 'public' AND ${ACTIVE_AUTHOR})`, params: [] };
  const v = viewer.id;
  return {
    sql: `(p.user_id = ? OR (${ACTIVE_AUTHOR} AND ${blockSql('p.user_id')}
      AND (p.visibility = 'public' OR (p.visibility = 'friends' AND EXISTS (
        SELECT 1 FROM friendships f
         WHERE f.user_low = LEAST(p.user_id, ?) AND f.user_high = GREATEST(p.user_id, ?))))))`,
    params: [v, v, v, v, v],
  };
}

/** Hides comments whose author blocked / was blocked by the viewer. */
function commentBlock(viewer: PostViewer): { sql: string; params: unknown[] } {
  if (viewer.isAdmin || viewer.id === null) return { sql: '1 = 1', params: [] };
  return { sql: blockSql('c.user_id'), params: [viewer.id, viewer.id] };
}

const POST_SELECT = `SELECT p.post_id, p.user_id, p.type, p.visibility, p.title, p.description, p.image_url, p.media_type, p.source,
    DATE_FORMAT(p.published_date, '%Y-%m-%d') AS published_date,
    p.reading_time_min, p.created_at, p.updated_at, ${AUTHOR_COLUMNS},
    (SELECT COUNT(*) FROM post_comments c WHERE c.post_id = p.post_id AND c.deleted_at IS NULL) AS comment_count,
    (SELECT COUNT(*) FROM post_likes l WHERE l.post_id = p.post_id) AS like_count,
    EXISTS (SELECT 1 FROM post_likes l WHERE l.post_id = p.post_id AND l.user_id = ?) AS is_liked,
    EXISTS (SELECT 1 FROM post_saves s WHERE s.post_id = p.post_id AND s.user_id = ?) AS is_saved`;

const COMMENT_COLUMNS = `c.comment_id, c.post_id, c.parent_comment_id, c.user_id, c.comment, c.deleted_at,
    c.created_at, c.updated_at, ${AUTHOR_COLUMNS},
    (SELECT COUNT(*) FROM comment_likes cl WHERE cl.comment_id = c.comment_id) AS like_count,
    EXISTS (SELECT 1 FROM comment_likes cl WHERE cl.comment_id = c.comment_id AND cl.user_id = ?) AS is_liked,
    (SELECT COUNT(*) FROM post_comments r WHERE r.parent_comment_id = c.comment_id AND r.deleted_at IS NULL) AS reply_count`;

interface AuthorRow {
  user_id: number | string;
  fname: string | null;
  lname: string | null;
  username: string | null;
  author_role: string | null;
  author_roles: number | null;
  author_image: string | null;
}

interface PostRow extends AuthorRow {
  post_id: number | string;
  type: PostRecord['type'];
  visibility: PostRecord['visibility'];
  title: string | null;
  description: string;
  image_url: string | null;
  media_type: 'image' | 'video' | null;
  source: PostSource;
  published_date: string;
  reading_time_min: number;
  created_at: Date | string;
  updated_at: Date | string;
  comment_count: number | string;
  like_count: number | string;
  is_liked: number | string;
  is_saved: number | string;
}

interface CommentRow extends AuthorRow {
  comment_id: number | string;
  post_id: number | string;
  parent_comment_id: number | string | null;
  comment: string;
  deleted_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
  like_count: number | string;
  is_liked: number | string;
  reply_count: number | string;
}

const iso = (d: Date | string) => new Date(d).toISOString();
const vid = (viewer: PostViewer) => viewer.id ?? 0;

function mapAuthor(row: AuthorRow): PostAuthor {
  let role: PostAuthor['role'] = 'member';
  if (row.author_role === 'guide') role = 'guide';
  else if (row.author_role === 'admin' || Number(row.author_roles) === 1) role = 'admin';
  return {
    id: Number(row.user_id),
    firstName: row.fname,
    lastName: row.lname,
    username: row.username || null,
    role,
    profileImage: row.author_image || null,
  };
}

function mapPost(row: PostRow): PostRecord {
  return {
    id: Number(row.post_id),
    userId: Number(row.user_id),
    type: row.type,
    visibility: row.visibility,
    title: row.title,
    description: row.description,
    imageUrl: row.image_url,
    mediaType: row.media_type ?? 'image',
    source: row.source ?? 'app',
    publishedDate: row.published_date,
    readingTimeMin: Number(row.reading_time_min),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    author: mapAuthor(row),
    commentCount: Number(row.comment_count),
    likeCount: Number(row.like_count),
    isLiked: Number(row.is_liked) === 1,
    isSaved: Number(row.is_saved) === 1,
  };
}

function mapComment(row: CommentRow): CommentRecord {
  return {
    id: Number(row.comment_id),
    postId: Number(row.post_id),
    parentId: row.parent_comment_id === null ? null : Number(row.parent_comment_id),
    userId: Number(row.user_id),
    comment: row.comment,
    isDeleted: row.deleted_at !== null,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    author: mapAuthor(row),
    likeCount: Number(row.like_count),
    isLiked: Number(row.is_liked) === 1,
    replyCount: Number(row.reply_count),
  };
}

const total = (rows: { total: number | string }[]) => Number(rows[0]?.total ?? 0);

const UPDATE_COLUMNS: Record<string, string> = {
  title: 'title',
  description: 'description',
  publishedDate: 'published_date',
  visibility: 'visibility',
  imageUrl: 'image_url',
  readingTimeMin: 'reading_time_min',
};

export const postRepository: PostRepository = {
  async create(userId, data) {
    const result = await databaseClient.execute(
      `INSERT INTO posts (user_id, type, visibility, title, description, image_url, published_date, reading_time_min, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        userId,
        data.type,
        data.visibility,
        data.title,
        data.description,
        data.imageUrl,
        data.publishedDate,
        data.readingTimeMin,
        data.source,
      ],
    );
    return Number(result.insertId);
  },

  async findCore(id) {
    const rows = await databaseClient.query<{
      post_id: number;
      user_id: number;
      type: PostCore['type'];
      visibility: PostCore['visibility'];
      image_url: string | null;
      media_type: 'image' | 'video' | null;
    }>(
      'SELECT post_id, user_id, type, visibility, image_url, media_type FROM posts WHERE post_id = ? LIMIT 1',
      [id],
    );
    const r = rows[0];
    return r
      ? {
          id: Number(r.post_id),
          userId: Number(r.user_id),
          type: r.type,
          visibility: r.visibility,
          imageUrl: r.image_url,
          mediaType: r.media_type ?? 'image',
        }
      : null;
  },

  async findVisible(id, viewer) {
    const vis = visibleTo(viewer);
    const rows = await databaseClient.query<PostRow>(
      `${POST_SELECT} FROM posts p ${AUTHOR_JOINS('p')} WHERE p.post_id = ? AND ${vis.sql} LIMIT 1`,
      [vid(viewer), vid(viewer), id, ...vis.params],
    );
    return rows[0] ? mapPost(rows[0]) : null;
  },

  async findPage(viewer, filters, { page, pageSize }) {
    const vis = visibleTo(viewer);
    const where: string[] = [vis.sql];
    const params: unknown[] = [...vis.params];
    let join = '';
    const joinParams: unknown[] = [];
    let order = 'p.created_at DESC, p.post_id DESC';
    if (filters.userId !== undefined) {
      where.push('p.user_id = ?');
      params.push(filters.userId);
    }
    if (filters.type) {
      where.push('p.type = ?');
      params.push(filters.type);
    }
    if (filters.source) {
      where.push('p.source = ?');
      params.push(filters.source);
    }
    // Author-role filter must mirror mapAuthor(): guide checked first, then
    // admin (u.role='admin' or legacy u.roles=1), member = neither.
    if (filters.authorRole === 'admin') {
      where.push(`(u.role = 'admin' OR u.roles = 1)`);
    } else if (filters.authorRole === 'guide') {
      where.push(`u.role = 'guide'`);
    } else if (filters.authorRole === 'member') {
      where.push(
        `(u.role IS NULL OR u.role NOT IN ('guide', 'admin')) AND (u.roles IS NULL OR u.roles <> 1)`,
      );
    }
    if (filters.feed === 'friends' && viewer.id !== null) {
      where.push(`p.user_id <> ? AND EXISTS (SELECT 1 FROM friendships f2
        WHERE f2.user_low = LEAST(p.user_id, ?) AND f2.user_high = GREATEST(p.user_id, ?))`);
      params.push(viewer.id, viewer.id, viewer.id);
    }
    if (filters.savedBy !== undefined) {
      join = 'JOIN post_saves ps ON ps.post_id = p.post_id AND ps.user_id = ?';
      joinParams.push(filters.savedBy);
      order = 'ps.created_at DESC, p.post_id DESC';
    }
    const from = `FROM posts p ${join} ${AUTHOR_JOINS('p')} WHERE ${where.join(' AND ')}`;
    const rows = await databaseClient.query<PostRow>(
      `${POST_SELECT} ${from} ORDER BY ${order} LIMIT ? OFFSET ?`,
      [vid(viewer), vid(viewer), ...joinParams, ...params, pageSize, (page - 1) * pageSize],
    );
    const totals = await databaseClient.query<{ total: number }>(
      `SELECT COUNT(*) AS total ${from}`,
      [...joinParams, ...params],
    );
    return { items: rows.map(mapPost), page, pageSize, totalItems: total(totals) };
  },

  async update(id, fields) {
    const sets: string[] = [];
    const params: unknown[] = [];
    for (const [field, column] of Object.entries(UPDATE_COLUMNS)) {
      if (field in fields && (fields as Record<string, unknown>)[field] !== undefined) {
        sets.push(`${column} = ?`);
        params.push((fields as Record<string, unknown>)[field]);
      }
    }
    if (sets.length === 0) return;
    await databaseClient.execute(`UPDATE posts SET ${sets.join(', ')} WHERE post_id = ?`, [
      ...params,
      id,
    ]);
  },

  async setImage(id, imageUrl, mediaType = 'image') {
    await databaseClient.execute('UPDATE posts SET image_url = ?, media_type = ? WHERE post_id = ?', [
      imageUrl,
      mediaType,
      id,
    ]);
  },

  async delete(id) {
    const result = await databaseClient.execute('DELETE FROM posts WHERE post_id = ?', [id]);
    return result.affectedRows > 0;
  },

  async findAuthor(userId) {
    const rows = await databaseClient.query<AuthorRow>(
      `SELECT u.use_id AS user_id, ${AUTHOR_COLUMNS}
         FROM \`user\` u
         LEFT JOIN guide_profiles gp ON gp.user_id = u.use_id AND gp.profile_status = 'published'
        WHERE u.use_id = ? LIMIT 1`,
      [userId],
    );
    return rows[0] ? mapAuthor(rows[0]) : null;
  },

  async like(postId, userId) {
    const r = await databaseClient.execute(
      'INSERT IGNORE INTO post_likes (post_id, user_id) VALUES (?, ?)',
      [postId, userId],
    );
    return r.affectedRows > 0;
  },

  async unlike(postId, userId) {
    const r = await databaseClient.execute(
      'DELETE FROM post_likes WHERE post_id = ? AND user_id = ?',
      [postId, userId],
    );
    return r.affectedRows > 0;
  },

  async likeCount(postId) {
    return total(
      await databaseClient.query<{ total: number }>(
        'SELECT COUNT(*) AS total FROM post_likes WHERE post_id = ?',
        [postId],
      ),
    );
  },

  async commentCount(postId) {
    return total(
      await databaseClient.query<{ total: number }>(
        'SELECT COUNT(*) AS total FROM post_comments WHERE post_id = ? AND deleted_at IS NULL',
        [postId],
      ),
    );
  },

  async save(postId, userId) {
    const r = await databaseClient.execute(
      'INSERT IGNORE INTO post_saves (user_id, post_id) VALUES (?, ?)',
      [userId, postId],
    );
    return r.affectedRows > 0;
  },

  async unsave(postId, userId) {
    const r = await databaseClient.execute(
      'DELETE FROM post_saves WHERE user_id = ? AND post_id = ?',
      [userId, postId],
    );
    return r.affectedRows > 0;
  },

  async report(postId, userId, reason, note) {
    try {
      const r = await databaseClient.execute(
        'INSERT INTO post_reports (post_id, reporter_id, reason, note) VALUES (?, ?, ?, ?)',
        [postId, userId, reason, note],
      );
      return Number(r.insertId);
    } catch (error) {
      if ((error as { code?: string }).code === 'ER_DUP_ENTRY') return null;
      throw error;
    }
  },

  async listReports(status, { page, pageSize }) {
    const where = status ? 'WHERE r.status = ?' : '';
    const params = status ? [status] : [];
    const rows = await databaseClient.query<ReportRow>(
      `${REPORT_SELECT} ${where} ORDER BY r.created_at DESC, r.report_id DESC LIMIT ? OFFSET ?`,
      [...params, pageSize, (page - 1) * pageSize],
    );
    const totals = await databaseClient.query<{ total: number }>(
      `SELECT COUNT(*) AS total FROM post_reports r ${where}`,
      params,
    );
    return { items: rows.map(mapReport), page, pageSize, totalItems: total(totals) };
  },

  async setReportStatus(reportId, status, adminId) {
    const r = await databaseClient.execute(
      'UPDATE post_reports SET status = ?, reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP WHERE report_id = ?',
      [status, adminId, reportId],
    );
    if (r.affectedRows === 0) return null;
    const rows = await databaseClient.query<ReportRow>(
      `${REPORT_SELECT} WHERE r.report_id = ? LIMIT 1`,
      [reportId],
    );
    return rows[0] ? mapReport(rows[0]) : null;
  },
};

interface ReportRow {
  report_id: number | string;
  post_id: number | string;
  reporter_id: number | string;
  reason: ReportReason;
  note: string | null;
  status: ReportStatus;
  reviewed_by: number | string | null;
  reviewed_at: Date | string | null;
  created_at: Date | string;
  fname: string | null;
  lname: string | null;
  post_user_id: number | string | null;
  post_title: string | null;
  post_description: string | null;
}

const REPORT_SELECT = `SELECT r.report_id, r.post_id, r.reporter_id, r.reason, r.note, r.status,
    r.reviewed_by, r.reviewed_at, r.created_at, u.fname, u.lname,
    p.user_id AS post_user_id, p.title AS post_title, LEFT(p.description, 200) AS post_description
  FROM post_reports r
  LEFT JOIN \`user\` u ON u.use_id = r.reporter_id
  LEFT JOIN posts p ON p.post_id = r.post_id`;

function mapReport(row: ReportRow): PostReportRecord {
  return {
    id: Number(row.report_id),
    postId: Number(row.post_id),
    reporterId: Number(row.reporter_id),
    reason: row.reason,
    note: row.note,
    status: row.status,
    reviewedBy: row.reviewed_by === null ? null : Number(row.reviewed_by),
    reviewedAt: row.reviewed_at ? iso(row.reviewed_at) : null,
    createdAt: iso(row.created_at),
    reporter: { id: Number(row.reporter_id), firstName: row.fname, lastName: row.lname },
    post: {
      id: Number(row.post_id),
      userId: Number(row.post_user_id ?? 0),
      title: row.post_title,
      excerpt: row.post_description ?? '',
    },
  };
}

const COMMENT_FROM = `FROM post_comments c ${AUTHOR_JOINS('c')}`;

export const commentRepository: CommentRepository = {
  async create(postId, userId, comment, parentId) {
    const result = await databaseClient.execute(
      'INSERT INTO post_comments (post_id, parent_comment_id, user_id, comment) VALUES (?, ?, ?, ?)',
      [postId, parentId, userId, comment],
    );
    return Number(result.insertId);
  },

  async findById(id) {
    const rows = await databaseClient.query<CommentRow>(
      `SELECT ${COMMENT_COLUMNS} ${COMMENT_FROM} WHERE c.comment_id = ? LIMIT 1`,
      [0, id],
    );
    return rows[0] ? mapComment(rows[0]) : null;
  },

  async findVisible(id, viewer) {
    const block = commentBlock(viewer);
    const rows = await databaseClient.query<CommentRow>(
      `SELECT ${COMMENT_COLUMNS} ${COMMENT_FROM} WHERE c.comment_id = ? AND ${block.sql} LIMIT 1`,
      [vid(viewer), id, ...block.params],
    );
    return rows[0] ? mapComment(rows[0]) : null;
  },

  async findTopLevelPage(postId, viewer, sort, { page, pageSize }) {
    const block = commentBlock(viewer);
    const where = `WHERE c.post_id = ? AND c.parent_comment_id IS NULL AND ${block.sql}`;
    const dir = sort === 'newest' ? 'DESC' : 'ASC';
    const rows = await databaseClient.query<CommentRow>(
      `SELECT ${COMMENT_COLUMNS} ${COMMENT_FROM} ${where}
        ORDER BY c.created_at ${dir}, c.comment_id ${dir} LIMIT ? OFFSET ?`,
      [vid(viewer), postId, ...block.params, pageSize, (page - 1) * pageSize],
    );
    const totals = await databaseClient.query<{ total: number }>(
      `SELECT COUNT(*) AS total FROM post_comments c ${where}`,
      [postId, ...block.params],
    );
    return { items: rows.map(mapComment), page, pageSize, totalItems: total(totals) };
  },

  async findReplyPreviews(parentIds, viewer, perParent) {
    if (parentIds.length === 0 || perParent <= 0) return [];
    const block = commentBlock(viewer);
    const rows = await databaseClient.query<CommentRow & { rn: number }>(
      `SELECT * FROM (
         SELECT ${COMMENT_COLUMNS},
                ROW_NUMBER() OVER (PARTITION BY c.parent_comment_id ORDER BY c.created_at, c.comment_id) AS rn
           ${COMMENT_FROM}
          WHERE c.parent_comment_id IN (?) AND c.deleted_at IS NULL AND ${block.sql}
       ) x WHERE x.rn <= ? ORDER BY x.parent_comment_id, x.rn`,
      [vid(viewer), parentIds, ...block.params, perParent],
    );
    return rows.map(mapComment);
  },

  async findRepliesPage(parentId, viewer, { page, pageSize }) {
    const block = commentBlock(viewer);
    const where = `WHERE c.parent_comment_id = ? AND c.deleted_at IS NULL AND ${block.sql}`;
    const rows = await databaseClient.query<CommentRow>(
      `SELECT ${COMMENT_COLUMNS} ${COMMENT_FROM} ${where}
        ORDER BY c.created_at ASC, c.comment_id ASC LIMIT ? OFFSET ?`,
      [vid(viewer), parentId, ...block.params, pageSize, (page - 1) * pageSize],
    );
    const totals = await databaseClient.query<{ total: number }>(
      `SELECT COUNT(*) AS total FROM post_comments c ${where}`,
      [parentId, ...block.params],
    );
    return { items: rows.map(mapComment), page, pageSize, totalItems: total(totals) };
  },

  async update(id, comment) {
    await databaseClient.execute('UPDATE post_comments SET comment = ? WHERE comment_id = ?', [
      comment,
      id,
    ]);
  },

  async delete(id) {
    const r = await databaseClient.execute('DELETE FROM post_comments WHERE comment_id = ?', [id]);
    return r.affectedRows > 0;
  },

  async softDelete(id) {
    await databaseClient.execute(
      "UPDATE post_comments SET comment = '', deleted_at = CURRENT_TIMESTAMP WHERE comment_id = ?",
      [id],
    );
    await databaseClient.execute('DELETE FROM comment_likes WHERE comment_id = ?', [id]);
  },

  async replyCount(parentId) {
    return total(
      await databaseClient.query<{ total: number }>(
        'SELECT COUNT(*) AS total FROM post_comments WHERE parent_comment_id = ? AND deleted_at IS NULL',
        [parentId],
      ),
    );
  },

  async like(commentId, userId) {
    const r = await databaseClient.execute(
      'INSERT IGNORE INTO comment_likes (comment_id, user_id) VALUES (?, ?)',
      [commentId, userId],
    );
    return r.affectedRows > 0;
  },

  async unlike(commentId, userId) {
    const r = await databaseClient.execute(
      'DELETE FROM comment_likes WHERE comment_id = ? AND user_id = ?',
      [commentId, userId],
    );
    return r.affectedRows > 0;
  },

  async likeCount(commentId) {
    return total(
      await databaseClient.query<{ total: number }>(
        'SELECT COUNT(*) AS total FROM comment_likes WHERE comment_id = ?',
        [commentId],
      ),
    );
  },
};
