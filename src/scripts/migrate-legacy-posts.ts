/**
 * Copies legacy posts + comments into the posts v2 tables (see
 * database/migrations/2026-12-03a_posts_v2.sql):
 *   user_posts           → posts          (source = 'legacy', visibility = public)
 *   user_posts_comments  → post_comments  (top-level, source = 'legacy')
 *
 * Idempotent: every imported row is logged in `legacy_posts_import`
 * (kind + legacy id → new id) and skipped next time. Legacy tables are only
 * read, never changed. Rows from deleted/missing users are skipped.
 *
 * Pictures: legacy files lived under the old web root (users/{id}/...). Pass
 * `--media-base=https://old-site.example` and each picture URL
 * `<media-base>/<user_picture>` is HEAD-checked; it is kept only when it
 * answers 200 with an image/* content type, otherwise image_url = NULL.
 * Without --media-base every picture becomes NULL. `--no-check` keeps the
 * URL without the HEAD request.
 *
 *   npm run posts:migrate-legacy -- --dry-run [--media-base=https://...]
 *   npm run posts:migrate-legacy -- --media-base=https://...
 *   node dist/scripts/migrate-legacy-posts.js --dry-run      # on the server after `npm run build`
 */
import type { MysqlTransactionContext } from '../database/client.js';
import { databaseClient } from '../database/client.js';
import { buildLegacyPostPlan } from './legacy-posts-etl.js';

const argv = process.argv.slice(2);
const dryRun = argv.includes('--dry-run');
const noCheck = argv.includes('--no-check');
const mediaBase = argv
  .find((a) => a.startsWith('--media-base='))
  ?.slice('--media-base='.length)
  .replace(/\/+$/, '');

const toSql = (d: Date) => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};

async function pictureUrl(path: string | null): Promise<string | null> {
  if (!path || !mediaBase) return null;
  const url = `${mediaBase}/${path.split('/').map(encodeURIComponent).join('/')}`;
  if (url.length > 500) return null;
  if (noCheck) return url;
  try {
    const res = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(10_000) });
    const type = res.headers.get('content-type') ?? '';
    return res.ok && type.startsWith('image/') ? url : null;
  } catch {
    return null;
  }
}

async function main() {
  if (mediaBase && !/^https?:\/\//i.test(mediaBase)) {
    throw new Error('--media-base must start with http:// or https://');
  }
  const now = new Date();
  const users = await databaseClient.query<{ use_id: number | string; isdel: number }>(
    'SELECT use_id, isdel FROM `user`',
  );
  const validUserIds = new Set(
    users.filter((u) => Number(u.isdel) === 0).map((u) => Number(u.use_id)),
  );

  const postRows = await databaseClient.query<{
    web_id: number | string;
    user_id: number | string;
    user_title: string | null;
    user_post: string | null;
    user_picture: string | null;
    user_date: string | null;
  }>('SELECT web_id, user_id, user_title, user_post, user_picture, user_date FROM user_posts');
  const commentRows = await databaseClient.query<{
    web_id: number | string;
    user_id: number | string;
    user_post_id: number | string;
    user_comments: string | null;
    user_date: string | null;
  }>('SELECT web_id, user_id, user_post_id, user_comments, user_date FROM user_posts_comments');

  const plan = buildLegacyPostPlan(
    postRows.map((r) => ({
      id: Number(r.web_id),
      userId: Number(r.user_id),
      title: r.user_title,
      post: r.user_post,
      picture: r.user_picture,
      date: r.user_date,
    })),
    commentRows.map((r) => ({
      id: Number(r.web_id),
      userId: Number(r.user_id),
      postId: Number(r.user_post_id),
      comment: r.user_comments,
      date: r.user_date,
    })),
    validUserIds,
    now,
  );

  const log = await databaseClient.query<{
    kind: 'post' | 'comment';
    legacy_id: number;
    new_id: number | null;
  }>('SELECT kind, legacy_id, new_id FROM legacy_posts_import');
  const importedPosts = new Map<number, number | null>();
  const importedComments = new Set<number>();
  for (const row of log) {
    if (row.kind === 'post')
      importedPosts.set(Number(row.legacy_id), row.new_id === null ? null : Number(row.new_id));
    else importedComments.add(Number(row.legacy_id));
  }

  // Posts imported earlier but deleted since: their comments are skipped, not re-created.
  const livePostIds = new Set(
    (
      await databaseClient.query<{ post_id: number }>(
        "SELECT post_id FROM posts WHERE source = 'legacy'",
      )
    ).map((r) => Number(r.post_id)),
  );

  const posts = plan.posts.filter((p) => !importedPosts.has(p.legacyId));
  const comments = plan.comments.filter((c) => !importedComments.has(c.legacyId));

  console.info('Legacy posts plan:', plan.stats);
  console.info(
    `To write now: ${posts.length} posts, ${comments.length} comments ` +
      `(already imported: ${plan.posts.length - posts.length} posts, ${plan.comments.length - comments.length} comments)`,
  );
  console.info(
    mediaBase
      ? `Pictures: checking ${posts.filter((p) => p.picturePath).length} candidates under ${mediaBase}${noCheck ? ' (no HEAD check)' : ''}`
      : 'Pictures: no --media-base given — legacy pictures will be imported as NULL',
  );

  const pictures = new Map<number, string | null>();
  let kept = 0;
  for (const p of posts) {
    const url = await pictureUrl(p.picturePath);
    pictures.set(p.legacyId, url);
    if (url) kept += 1;
  }
  if (mediaBase) console.info(`Pictures kept: ${kept}`);

  if (dryRun) {
    const reasons = plan.skipped.reduce<Record<string, number>>((acc, s) => {
      const key = `${s.kind}:${s.reason}`;
      acc[key] = (acc[key] ?? 0) + 1;
      return acc;
    }, {});
    console.info('Skipped rows by reason:', reasons);
    console.info('Dry run — nothing written.');
    return;
  }

  let writtenComments = 0;
  let orphanComments = 0;
  await databaseClient.transaction(async (tx) => {
    const conn = (tx as MysqlTransactionContext).connection;
    for (const p of posts) {
      const created = toSql(p.createdAt);
      const imageUrl = pictures.get(p.legacyId) ?? null;
      const [result] = await conn.query(
        `INSERT INTO posts (user_id, type, visibility, source, title, description, image_url,
                            published_date, reading_time_min, created_at, updated_at)
         VALUES (?, ?, 'public', 'legacy', ?, ?, ?, ?, ?, ?, ?)`,
        [
          p.userId,
          p.type,
          p.title,
          p.description,
          imageUrl,
          p.publishedDate,
          p.readingTimeMin,
          created,
          created,
        ],
      );
      const newId = Number((result as { insertId: number }).insertId);
      importedPosts.set(p.legacyId, newId);
      livePostIds.add(newId);
      await conn.query(
        `INSERT INTO legacy_posts_import (kind, legacy_id, new_id, note) VALUES ('post', ?, ?, ?)`,
        [p.legacyId, newId, p.picturePath && !imageUrl ? 'picture_dropped' : null],
      );
    }
    for (const c of comments) {
      const postId = importedPosts.get(c.legacyPostId);
      if (!postId || !livePostIds.has(postId)) {
        orphanComments += 1;
        continue;
      }
      const created = toSql(c.createdAt);
      const [result] = await conn.query(
        `INSERT INTO post_comments (post_id, parent_comment_id, user_id, comment, source, created_at, updated_at)
         VALUES (?, NULL, ?, ?, 'legacy', ?, ?)`,
        [postId, c.userId, c.comment, created, created],
      );
      await conn.query(
        `INSERT INTO legacy_posts_import (kind, legacy_id, new_id) VALUES ('comment', ?, ?)`,
        [c.legacyId, Number((result as { insertId: number }).insertId)],
      );
      writtenComments += 1;
    }
  });
  console.info(
    `Done: wrote ${posts.length} posts (${kept} with pictures) and ${writtenComments} comments` +
      (orphanComments
        ? ` (${orphanComments} comments skipped: their post was deleted after import)`
        : '') +
      '.',
  );
}

main()
  .catch((error: unknown) => {
    console.error('Legacy posts migration failed:', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => databaseClient.disconnect());
