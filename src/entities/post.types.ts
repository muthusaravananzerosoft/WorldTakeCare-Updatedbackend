/** Travel posts + comments domain types (v2: types, visibility, replies, likes, saves, reports). */

export const POST_TYPES = ['story', 'status'] as const;
export type PostType = (typeof POST_TYPES)[number];

export const POST_VISIBILITIES = ['public', 'friends', 'private'] as const;
export type PostVisibility = (typeof POST_VISIBILITIES)[number];

/** Provenance of the row — 'app' member post, 'legacy' import, 'admin' created by an admin account. */
export const POST_SOURCES = ['app', 'legacy', 'admin'] as const;
export type PostSource = (typeof POST_SOURCES)[number];

export const REPORT_REASONS = [
  'spam',
  'harassment',
  'hate',
  'nudity',
  'violence',
  'scam',
  'misinformation',
  'other',
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_STATUSES = ['open', 'reviewed', 'dismissed', 'actioned'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const COMMENT_SORTS = ['oldest', 'newest'] as const;
export type CommentSort = (typeof COMMENT_SORTS)[number];

export const POST_MEDIA_TYPES = ['image', 'video'] as const;
export type PostMediaType = (typeof POST_MEDIA_TYPES)[number];

/** Limits per post type. */
export const POST_LIMITS = {
  titleMax: 300,
  storyDescriptionMax: 20_000,
  statusDescriptionMax: 5_000,
  commentMax: 2_000,
  reportNoteMax: 500,
} as const;

/** Who is asking. `null` id = guest. Admins bypass visibility (moderation). */
export interface PostViewer {
  id: number | null;
  isAdmin: boolean;
}

/** Public author card embedded in posts and comments. */
export interface PostAuthor {
  id: number;
  firstName: string | null;
  lastName: string | null;
  username: string | null;
  role: 'member' | 'guide' | 'admin';
  profileImage: string | null;
}

/** Bare post row used for ownership / visibility rules. */
export interface PostCore {
  id: number;
  userId: number;
  type: PostType;
  visibility: PostVisibility;
  /** Media URL (image or video); mediaType says which. Kept as imageUrl for API compatibility. */
  imageUrl: string | null;
  mediaType: PostMediaType;
}

export interface PostRecord extends PostCore {
  title: string | null;
  description: string;
  source: PostSource;
  publishedDate: string;
  readingTimeMin: number;
  createdAt: string;
  updatedAt: string;
  author: PostAuthor;
  commentCount: number;
  likeCount: number;
  isLiked: boolean;
  isSaved: boolean;
}

export interface CommentRecord {
  id: number;
  postId: number;
  parentId: number | null;
  userId: number;
  comment: string;
  isDeleted: boolean;
  createdAt: string;
  updatedAt: string;
  author: PostAuthor;
  likeCount: number;
  isLiked: boolean;
  replyCount: number;
}

export interface CreatePostInput {
  type: PostType;
  visibility: PostVisibility;
  title: string | null;
  description: string;
  publishedDate: string;
}

/** Validated create payload (story: title + publishedDate guaranteed by the validator). */
export interface CreatePostRequest {
  type: PostType;
  visibility: PostVisibility;
  title?: string | null | undefined;
  description: string;
  publishedDate?: string | undefined;
}

export interface UpdatePostInput {
  title?: string | null;
  description?: string;
  publishedDate?: string;
  visibility?: PostVisibility;
  /** Only `null` is accepted (remove the image); new images go through the upload endpoint. */
  imageUrl?: null;
}

export interface PostListFilters {
  userId?: number | undefined;
  type?: PostType | undefined;
  /** `friends` = only posts by the viewer's friends. */
  feed?: 'all' | 'friends' | undefined;
  /** Only posts saved by this user (GET /posts/saved). */
  savedBy?: number | undefined;
  /** Filter by provenance (GET /posts?source=) — 'app' community feed, 'admin' official posts. */
  source?: PostSource | undefined;
  /** Only posts authored by accounts with this role (GET /admin/posts manager). */
  authorRole?: PostAuthor['role'] | undefined;
}

export interface PostResult {
  id: number;
  type: PostType;
  visibility: PostVisibility;
  /** 'admin' marks posts created by an admin account (POST /admin/posts or /posts). */
  source: PostSource;
  title: string | null;
  description: string;
  /** Media URL — image or video depending on mediaType. */
  imageUrl: string | null;
  mediaType: PostMediaType;
  readingTimeMin: number;
  publishedDate: string;
  createdAt: string;
  updatedAt: string;
  author: PostAuthor;
  commentCount: number;
  likeCount: number;
  isLiked: boolean;
  isSaved: boolean;
  isOwner: boolean;
}

export interface CommentResult {
  id: number;
  postId: number;
  parentId: number | null;
  comment: string;
  isDeleted: boolean;
  createdAt: string;
  updatedAt: string;
  /** null for a soft-deleted comment. */
  author: PostAuthor | null;
  likeCount: number;
  isLiked: boolean;
  replyCount: number;
  /** First replies (oldest first) — only on top-level comments in the comments list. */
  replies?: CommentResult[];
}

export interface PostReportRecord {
  id: number;
  postId: number;
  reporterId: number;
  reason: ReportReason;
  note: string | null;
  status: ReportStatus;
  reviewedBy: number | null;
  reviewedAt: string | null;
  createdAt: string;
  reporter: { id: number; firstName: string | null; lastName: string | null };
  post: { id: number; userId: number; title: string | null; excerpt: string };
}
