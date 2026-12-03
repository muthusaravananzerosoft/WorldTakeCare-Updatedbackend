/**
 * Pure planning step of the legacy posts ETL — no database or network
 * access, so it is unit tested. Input: legacy `user_posts` and
 * `user_posts_comments` rows. Output: what to insert into `posts` /
 * `post_comments`.
 *
 * Legacy quirks handled here:
 * - `user_date` is "Month dd hh:mm:ss am" with NO year (bug B-19). Rule: the
 *   year is the import year unless that would put the date in the future, in
 *   which case it is the previous year. A comment is never dated before its
 *   post: it takes the post's year (+1 if it would fall earlier), clamped to
 *   the post date if that lands in the future. Unparseable dates → import time.
 * - Text was stored raw (XSS, bug B-17): HTML tags are stripped and basic
 *   entities decoded. Rows that end up empty are skipped.
 * - Pictures were unrestricted uploads (bug B-29): only relative paths with
 *   an image extension are kept as candidates; the runner checks they exist.
 */

export interface LegacyPostRow {
  id: number;
  userId: number;
  title: string | null;
  post: string | null;
  picture: string | null;
  date: string | null;
}

export interface LegacyCommentRow {
  id: number;
  userId: number;
  postId: number;
  comment: string | null;
  date: string | null;
}

export interface PlannedPost {
  legacyId: number;
  userId: number;
  type: 'story' | 'status';
  title: string | null;
  description: string;
  /** Relative legacy path (e.g. users/12/1600_x.jpg) still to be checked, or null. */
  picturePath: string | null;
  createdAt: Date;
  publishedDate: string;
  /** Same estimate the API uses (200 words/min, min 1). */
  readingTimeMin: number;
}

export interface PlannedComment {
  legacyId: number;
  legacyPostId: number;
  userId: number;
  comment: string;
  createdAt: Date;
}

export interface SkippedRow {
  kind: 'post' | 'comment';
  legacyId: number;
  reason: 'deleted_or_missing_user' | 'empty' | 'post_not_imported';
}

export interface LegacyPostPlan {
  posts: PlannedPost[];
  comments: PlannedComment[];
  skipped: SkippedRow[];
  stats: {
    postRows: number;
    commentRows: number;
    posts: number;
    stories: number;
    statuses: number;
    withPictureCandidate: number;
    comments: number;
    undatedRows: number;
    skippedPosts: number;
    skippedComments: number;
  };
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  '#39': "'",
};

/** Strips HTML tags, decodes basic entities and collapses runs of blank space. */
export function cleanLegacyText(value: string | null | undefined): string {
  if (!value) return '';
  return value
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+|#39);/gi, (match, name: string) => {
      const key = name.toLowerCase();
      if (ENTITIES[key] !== undefined) return ENTITIES[key];
      if (key.startsWith('#x')) return String.fromCodePoint(parseInt(key.slice(2), 16));
      if (key.startsWith('#')) return String.fromCodePoint(Number(key.slice(1)));
      return match;
    })
    .replace(/<[^>]*>/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

interface DateParts {
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

/** Parses "Month dd hh:mm(:ss) am/pm" (no year). Returns null when unparseable. */
export function parseLegacyDateParts(value: string | null | undefined): DateParts | null {
  if (!value) return null;
  const m = value
    .trim()
    .match(/^([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap])?\.?\s*m?\.?$/i);
  if (!m) return null;
  const month = MONTHS.indexOf(m[1]!.slice(0, 3).toLowerCase());
  const day = Number(m[2]);
  let hour = Number(m[3]);
  const minute = Number(m[4]);
  const second = Number(m[5] ?? 0);
  const meridiem = m[6]?.toLowerCase();
  if (month < 0 || day < 1 || day > 31 || minute > 59 || second > 59) return null;
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    if (meridiem === 'p' && hour !== 12) hour += 12;
    if (meridiem === 'a' && hour === 12) hour = 0;
  } else if (hour > 23) return null;
  return { month, day, hour, minute, second };
}

function build(parts: DateParts, year: number): Date | null {
  const d = new Date(year, parts.month, parts.day, parts.hour, parts.minute, parts.second);
  // Reject roll-over (e.g. Feb 30 or Feb 29 in a non-leap year).
  return d.getMonth() === parts.month ? d : null;
}

/** Year rule: this year, or last year if that would be in the future. */
export function resolveLegacyDate(value: string | null | undefined, now: Date): Date | null {
  const parts = parseLegacyDateParts(value);
  if (!parts) return null;
  const year = now.getFullYear();
  const thisYear = build(parts, year);
  if (thisYear && thisYear.getTime() <= now.getTime()) return thisYear;
  return build(parts, year - 1) ?? build(parts, year - 2);
}

/** Comment date: never earlier than its post, never in the future. */
export function resolveLegacyCommentDate(
  value: string | null | undefined,
  postDate: Date,
  now: Date,
): Date | null {
  const parts = parseLegacyDateParts(value);
  if (!parts) return null;
  let candidate = build(parts, postDate.getFullYear());
  if (!candidate || candidate.getTime() < postDate.getTime()) {
    candidate = build(parts, postDate.getFullYear() + 1);
  }
  if (
    !candidate ||
    candidate.getTime() > now.getTime() ||
    candidate.getTime() < postDate.getTime()
  ) {
    return postDate;
  }
  return candidate;
}

const IMAGE_PATH = /\.(jpe?g|png|gif|webp)$/i;

/** Normalises a legacy picture column to a safe relative path, or null. */
export function legacyPicturePath(value: string | null | undefined): string | null {
  const path = (value ?? '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.?\/+/, '');
  if (!path || path.includes('..') || /^[a-z]+:/i.test(path)) return null;
  if (!IMAGE_PATH.test(path)) return null;
  return path;
}

/** Local calendar date (YYYY-MM-DD) of a Date. */
export function localIsoDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function buildLegacyPostPlan(
  postRows: LegacyPostRow[],
  commentRows: LegacyCommentRow[],
  validUserIds: ReadonlySet<number>,
  now: Date,
): LegacyPostPlan {
  const posts: PlannedPost[] = [];
  const comments: PlannedComment[] = [];
  const skipped: SkippedRow[] = [];
  let undatedRows = 0;
  const postDates = new Map<number, Date>();

  for (const row of [...postRows].sort((a, b) => a.id - b.id)) {
    if (!validUserIds.has(row.userId)) {
      skipped.push({ kind: 'post', legacyId: row.id, reason: 'deleted_or_missing_user' });
      continue;
    }
    const title = cleanLegacyText(row.title).slice(0, 300);
    const description = cleanLegacyText(row.post).slice(0, 20_000);
    const picturePath = legacyPicturePath(row.picture);
    if (!description && !title) {
      skipped.push({ kind: 'post', legacyId: row.id, reason: 'empty' });
      continue;
    }
    let createdAt = resolveLegacyDate(row.date, now);
    if (!createdAt) {
      undatedRows += 1;
      createdAt = now;
    }
    postDates.set(row.id, createdAt);
    const isStory = title.length > 0;
    posts.push({
      legacyId: row.id,
      userId: row.userId,
      type: isStory ? 'story' : 'status',
      title: isStory ? title : null,
      // A story with only a title still needs a description (NOT NULL in the API shape).
      description: description || title,
      picturePath,
      createdAt,
      publishedDate: localIsoDate(createdAt),
      readingTimeMin: Math.max(
        1,
        Math.ceil((description || title).split(/\s+/).filter(Boolean).length / 200),
      ),
    });
  }

  for (const row of [...commentRows].sort((a, b) => a.id - b.id)) {
    const postDate = postDates.get(row.postId);
    if (!postDate) {
      skipped.push({ kind: 'comment', legacyId: row.id, reason: 'post_not_imported' });
      continue;
    }
    if (!validUserIds.has(row.userId)) {
      skipped.push({ kind: 'comment', legacyId: row.id, reason: 'deleted_or_missing_user' });
      continue;
    }
    const comment = cleanLegacyText(row.comment).slice(0, 2000);
    if (!comment) {
      skipped.push({ kind: 'comment', legacyId: row.id, reason: 'empty' });
      continue;
    }
    let createdAt = resolveLegacyCommentDate(row.date, postDate, now);
    if (!createdAt) {
      undatedRows += 1;
      createdAt = postDate;
    }
    comments.push({
      legacyId: row.id,
      legacyPostId: row.postId,
      userId: row.userId,
      comment,
      createdAt,
    });
  }

  const stories = posts.filter((p) => p.type === 'story').length;
  return {
    posts,
    comments,
    skipped,
    stats: {
      postRows: postRows.length,
      commentRows: commentRows.length,
      posts: posts.length,
      stories,
      statuses: posts.length - stories,
      withPictureCandidate: posts.filter((p) => p.picturePath).length,
      comments: comments.length,
      undatedRows,
      skippedPosts: skipped.filter((s) => s.kind === 'post').length,
      skippedComments: skipped.filter((s) => s.kind === 'comment').length,
    },
  };
}
