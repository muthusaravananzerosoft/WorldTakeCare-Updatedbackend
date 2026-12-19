import { access, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { POST_EVENTS } from '../src/realtime/events.js';
import { createPostService, readingTimeMinutes } from '../src/services/post.service.js';
import { createPostWorld, fakeFile } from './helpers/post-fakes.js';

const OWNER = 7;
const FRIEND = 8;
const STRANGER = 9;
type Who = { id: number; role: 'member' | 'guide' | 'admin' };
const owner: Who = { id: OWNER, role: 'member' };
const friend: Who = { id: FRIEND, role: 'member' };
const stranger: Who = { id: STRANGER, role: 'member' };
const admin: Who = { id: 1, role: 'admin' };
const pageReq = { page: 1, pageSize: 10 };

function setup() {
  const world = createPostWorld();
  for (const id of [1, OWNER, FRIEND, STRANGER])
    world.addUser(id, id === 1 ? { role: 'admin' } : {});
  world.befriend(OWNER, FRIEND);
  const service = createPostService({
    posts: world.postRepo,
    comments: world.commentRepo,
    storage: world.storage,
    notifier: world.notifier,
    now: () => new Date('2026-12-03T06:00:00Z'),
    replyPreviewCount: 2,
  });
  const story = (visibility: 'public' | 'friends' | 'private' = 'public', by = owner) =>
    service.create(by, {
      type: 'story',
      visibility,
      title: `A ${visibility} story`,
      description: 'Temples and markets of Madurai',
      publishedDate: '2026-11-19',
    });
  const status = (visibility: 'public' | 'friends' | 'private' = 'public', by = owner) =>
    service.create(by, { type: 'status', visibility, description: 'Landed in Chennai!' });
  return { world, service, story, status };
}

describe('post service — create / types', () => {
  it('estimates reading time at 200 wpm, minimum 1', () => {
    expect(readingTimeMinutes('one two')).toBe(1);
    expect(readingTimeMinutes(Array(401).fill('w').join(' '))).toBe(3);
  });

  it('creates a story with the original shape plus v2 fields', async () => {
    const { story } = setup();
    const post = await story();
    expect(post).toMatchObject({
      type: 'story',
      visibility: 'public',
      title: 'A public story',
      publishedDate: '2026-11-19',
      readingTimeMin: 1,
      imageUrl: null,
      likeCount: 0,
      commentCount: 0,
      isLiked: false,
      isSaved: false,
      isOwner: true,
      author: { id: OWNER, username: 'user7', role: 'member', profileImage: null },
    });
  });

  it('creates a status with a null title and publishedDate defaulting to today', async () => {
    const { status } = setup();
    const post = await status();
    expect(post).toMatchObject({ type: 'status', title: null, publishedDate: '2026-12-03' });
  });

  it('marks posts created by an admin account as source=admin', async () => {
    const { service } = setup();
    const adminPost = await service.create(admin, {
      type: 'status',
      visibility: 'public',
      description: 'Admin announcement',
    });
    expect(adminPost.source).toBe('admin');
    expect(adminPost.author.role).toBe('admin');
    const memberPost = await service.create(owner, {
      type: 'status',
      visibility: 'public',
      description: 'Hi there',
    });
    expect(memberPost.source).toBe('app');
  });

  it('filters the feed by source (app vs admin)', async () => {
    const { service, story } = setup();
    await service.create(admin, {
      type: 'status',
      visibility: 'public',
      description: 'Official news',
    });
    await story();
    const adminOnly = await service.list(null, { source: 'admin' }, pageReq);
    expect(adminOnly.posts).toHaveLength(1);
    expect(adminOnly.posts[0]!.source).toBe('admin');
    const community = await service.list(null, { source: 'app' }, pageReq);
    expect(community.posts).toHaveLength(1);
    expect(community.posts[0]!.source).toBe('app');
  });

  it('authorRole=admin lists posts by any admin account', async () => {
    const { world, service, story } = setup();
    world.addUser(2, { role: 'admin' });
    await service.create(admin, {
      type: 'status',
      visibility: 'private',
      description: 'Admin one',
    });
    await service.create(
      { id: 2, role: 'admin' },
      { type: 'status', visibility: 'public', description: 'Admin two' },
    );
    await story();
    const res = await service.list(admin, { authorRole: 'admin' }, pageReq);
    expect(res.posts).toHaveLength(2);
    expect(res.posts.every((p) => p.author.role === 'admin')).toBe(true);
    // non-admin viewers get nothing (all admin posts here are private/public-bypassed)
    const guest = await service.list(null, { authorRole: 'admin' }, pageReq);
    expect(guest.posts).toHaveLength(1); // only the public one
  });

  it('a story cannot drop its title; a status description is capped at 5000', async () => {
    const { service, story, status } = setup();
    const s = await story();
    await expect(service.update(s.id, owner, { title: null })).rejects.toMatchObject({
      statusCode: 400,
    });
    const st = await status();
    await expect(
      service.update(st.id, owner, { description: 'x'.repeat(5001) }),
    ).rejects.toMatchObject({
      statusCode: 400,
    });
    const updated = await service.update(st.id, owner, {
      title: 'Now titled',
      description: 'short',
    });
    expect(updated.title).toBe('Now titled');
  });

  it('only the owner or an admin may edit or delete (others get 404)', async () => {
    const { service, story } = setup();
    const post = await story();
    await expect(service.update(post.id, stranger, { title: 'Hacked' })).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(service.delete(post.id, friend)).rejects.toMatchObject({ statusCode: 404 });
    expect((await service.update(post.id, admin, { title: 'Moderated' })).title).toBe('Moderated');
    await service.delete(post.id, owner);
    await expect(service.getById(post.id, owner)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('recomputes reading time when the description changes', async () => {
    const { service, story } = setup();
    const post = await story();
    const updated = await service.update(post.id, owner, {
      description: Array(600).fill('w').join(' '),
    });
    expect(updated.readingTimeMin).toBe(3);
  });
});

describe('post service — visibility & blocks', () => {
  it('guests see public posts only', async () => {
    const { service, story } = setup();
    const pub = await story('public');
    const fr = await story('friends');
    const pr = await story('private');
    const list = await service.list(null, {}, pageReq);
    expect(list.posts.map((p) => p.id)).toEqual([pub.id]);
    await expect(service.getById(fr.id, null)).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.getById(pr.id, null)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('friends see friends posts; strangers do not; private is owner-only', async () => {
    const { service, story } = setup();
    const pub = await story('public');
    const fr = await story('friends');
    const pr = await story('private');
    const ids = async (who: Who) =>
      (await service.list(who, {}, pageReq)).posts.map((p) => p.id).sort();
    expect(await ids(friend)).toEqual([pub.id, fr.id].sort());
    expect(await ids(stranger)).toEqual([pub.id]);
    expect(await ids(owner)).toEqual([pub.id, fr.id, pr.id].sort());
    expect((await ids(admin)).length).toBe(3);
  });

  it('a block in either direction hides posts and rejects likes/comments with 404', async () => {
    const { world, service, story } = setup();
    const post = await story('public');
    world.block(OWNER, STRANGER);
    expect((await service.list(stranger, {}, pageReq)).posts).toHaveLength(0);
    await expect(service.getById(post.id, stranger)).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.like(post.id, stranger)).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.addComment(post.id, stranger, 'hi')).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(service.save(post.id, stranger)).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.report(post.id, stranger, { reason: 'spam' })).rejects.toMatchObject({
      statusCode: 404,
    });

    const world2 = setup();
    const p2 = await world2.story('public');
    world2.world.block(STRANGER, OWNER);
    await expect(world2.service.getById(p2.id, stranger)).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it('posts by inactive authors are hidden from everyone but the author and admins', async () => {
    const { world, service, story } = setup();
    const post = await story('public');
    world.addUser(OWNER, { active: false });
    await expect(service.getById(post.id, null)).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.getById(post.id, friend)).rejects.toMatchObject({ statusCode: 404 });
    expect((await service.getById(post.id, owner)).id).toBe(post.id);
    expect((await service.getById(post.id, admin)).id).toBe(post.id);
  });

  it('comments by users blocked with the viewer are hidden', async () => {
    const { world, service, story } = setup();
    const post = await story('public');
    await service.addComment(post.id, friend, 'from friend');
    await service.addComment(post.id, owner, 'from owner');
    world.block(STRANGER, FRIEND);
    const list = await service.listComments(post.id, stranger, 'oldest', pageReq);
    expect(list.comments.map((c) => c.comment)).toEqual(['from owner']);
  });
});

describe('post service — list filters', () => {
  it('?userId= shows the owner every own post but others only what they may see', async () => {
    const { service, story, status } = setup();
    await story('public');
    await status('private');
    await story('public', friend);
    expect((await service.list(owner, { userId: OWNER }, pageReq)).total).toBe(2);
    expect((await service.list(stranger, { userId: OWNER }, pageReq)).total).toBe(1);
  });

  it('?type= filters story / status', async () => {
    const { service, story, status } = setup();
    await story();
    await status();
    const statuses = await service.list(null, { type: 'status' }, pageReq);
    expect(statuses.posts.map((p) => p.type)).toEqual(['status']);
  });

  it('?feed=friends lists only friends posts and needs a token', async () => {
    const { service, story } = setup();
    await story('friends');
    await story('public', stranger);
    await story('public', friend);
    const feed = await service.list(friend, { feed: 'friends' }, pageReq);
    expect(feed.posts.map((p) => p.author.id)).toEqual([OWNER]);
    await expect(service.list(null, { feed: 'friends' }, pageReq)).rejects.toMatchObject({
      statusCode: 401,
    });
  });

  it('keeps the original paged list shape', async () => {
    const { service, story } = setup();
    await story();
    const list = await service.list(null, {}, { page: 1, pageSize: 10 });
    expect(Object.keys(list).sort()).toEqual(['limit', 'page', 'posts', 'total', 'totalPages']);
  });
});

describe('post service — likes', () => {
  it('toggles idempotently and returns { isLiked, likeCount }', async () => {
    const { service, story } = setup();
    const post = await story();
    expect(await service.like(post.id, friend)).toEqual({ isLiked: true, likeCount: 1 });
    expect(await service.like(post.id, friend)).toEqual({ isLiked: true, likeCount: 1 });
    expect(await service.like(post.id, stranger)).toEqual({ isLiked: true, likeCount: 2 });
    expect((await service.getById(post.id, friend)).isLiked).toBe(true);
    expect(await service.unlike(post.id, friend)).toEqual({ isLiked: false, likeCount: 1 });
    expect(await service.unlike(post.id, friend)).toEqual({ isLiked: false, likeCount: 1 });
  });

  it('notifies the owner once per new like, never for self-likes', async () => {
    const { world, service, story } = setup();
    const post = await story();
    await service.like(post.id, owner);
    await service.like(post.id, friend);
    await service.like(post.id, friend);
    const liked = world.pushed.filter((p) => p.event === POST_EVENTS.LIKED);
    expect(liked).toHaveLength(1);
    expect(liked[0]).toMatchObject({ userId: OWNER, payload: { postId: post.id, likeCount: 2 } });
    expect(world.pushed.some((p) => p.event === POST_EVENTS.COUNTS && p.userId === OWNER)).toBe(
      true,
    );
  });

  it('likes comments too', async () => {
    const { world, service, story } = setup();
    const post = await story();
    const c = await service.addComment(post.id, friend, 'Lovely');
    expect(await service.likeComment(post.id, c.id, owner)).toEqual({
      isLiked: true,
      likeCount: 1,
    });
    expect(await service.likeComment(post.id, c.id, owner)).toEqual({
      isLiked: true,
      likeCount: 1,
    });
    expect(world.pushed.filter((p) => p.event === POST_EVENTS.COMMENT_LIKED)).toHaveLength(1);
    expect(await service.unlikeComment(post.id, c.id, owner)).toEqual({
      isLiked: false,
      likeCount: 0,
    });
  });
});

describe('post service — comments & replies', () => {
  it('adds comments and notifies the post owner', async () => {
    const { world, service, story } = setup();
    const post = await story();
    const c = await service.addComment(post.id, friend, 'Nice trip!');
    expect(c).toMatchObject({
      postId: post.id,
      parentId: null,
      comment: 'Nice trip!',
      replyCount: 0,
      author: { id: FRIEND },
    });
    expect(world.pushed.find((p) => p.event === POST_EVENTS.COMMENTED)).toMatchObject({
      userId: OWNER,
    });
    await service.addComment(post.id, owner, 'Thanks');
    expect(world.pushed.filter((p) => p.event === POST_EVENTS.COMMENTED)).toHaveLength(1);
  });

  it('a reply to a reply attaches to the top-level parent and notifies the replied-to author', async () => {
    const { world, service, story } = setup();
    const post = await story();
    const top = await service.addComment(post.id, friend, 'Top');
    const r1 = await service.addComment(post.id, stranger, 'Reply 1', top.id);
    expect(r1.parentId).toBe(top.id);
    const r2 = await service.addComment(post.id, owner, 'Reply to reply', r1.id);
    expect(r2.parentId).toBe(top.id);
    const replied = world.pushed.filter((p) => p.event === POST_EVENTS.COMMENT_REPLIED);
    expect(replied.map((p) => p.userId)).toEqual([FRIEND, STRANGER]);
  });

  it('lists top-level comments with replyCount and the first replies; replies are paged separately', async () => {
    const { service, story } = setup();
    const post = await story();
    const a = await service.addComment(post.id, friend, 'A');
    await service.addComment(post.id, friend, 'B');
    for (const t of ['r1', 'r2', 'r3']) await service.addComment(post.id, owner, t, a.id);

    const oldest = await service.listComments(post.id, null, 'oldest', pageReq);
    expect(oldest.total).toBe(2);
    expect(oldest.comments[0]).toMatchObject({ comment: 'A', replyCount: 3 });
    expect(oldest.comments[0]!.replies!.map((r) => r.comment)).toEqual(['r1', 'r2']);
    expect(oldest.comments[1]!.replies).toEqual([]);

    const newest = await service.listComments(post.id, null, 'newest', pageReq);
    expect(newest.comments.map((c) => c.comment)).toEqual(['B', 'A']);

    const replies = await service.listReplies(post.id, a.id, null, { page: 2, pageSize: 2 });
    expect(replies).toMatchObject({ total: 3, page: 2, totalPages: 2 });
    expect(replies.replies.map((r) => r.comment)).toEqual(['r3']);
  });

  it('delete rule: parent with replies is soft-deleted, then removed with its last reply', async () => {
    const { world, service, story } = setup();
    const post = await story();
    const top = await service.addComment(post.id, friend, 'Top');
    const reply = await service.addComment(post.id, owner, 'Reply', top.id);
    await service.deleteComment(post.id, top.id, friend);
    const list = await service.listComments(post.id, null, 'oldest', pageReq);
    expect(list.comments[0]).toMatchObject({
      isDeleted: true,
      author: null,
      comment: 'This comment was deleted.',
    });
    await expect(service.addComment(post.id, stranger, 'late', top.id)).rejects.toMatchObject({
      statusCode: 404,
    });
    await service.deleteComment(post.id, reply.id, owner);
    expect(world.comments.size).toBe(0);
  });

  it('a top-level comment without replies is removed outright', async () => {
    const { world, service, story } = setup();
    const post = await story();
    const c = await service.addComment(post.id, friend, 'bye');
    await service.deleteComment(post.id, c.id, friend);
    expect(world.comments.size).toBe(0);
  });

  it('only the comment author or an admin can edit/delete it', async () => {
    const { service, story } = setup();
    const post = await story();
    const c = await service.addComment(post.id, friend, 'mine');
    await expect(service.updateComment(post.id, c.id, stranger, 'x')).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(service.deleteComment(post.id, c.id, owner)).rejects.toMatchObject({
      statusCode: 404,
    });
    expect((await service.updateComment(post.id, c.id, friend, 'edited')).comment).toBe('edited');
    await service.deleteComment(post.id, c.id, admin);
  });

  it('rejects a comment id from another post', async () => {
    const { service, story } = setup();
    const p1 = await story();
    const p2 = await story();
    const c = await service.addComment(p1.id, friend, 'hi');
    await expect(service.updateComment(p2.id, c.id, friend, 'x')).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(service.addComment(p2.id, friend, 'x', c.id)).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});

describe('post service — saves & reports', () => {
  it('saves are idempotent and listed newest-saved first', async () => {
    const { service, story } = setup();
    const a = await story();
    const b = await story();
    expect(await service.save(a.id, friend)).toEqual({ isSaved: true });
    await service.save(b.id, friend);
    await service.save(a.id, friend);
    const saved = await service.listSaved(friend, pageReq);
    expect(saved.posts.map((p) => p.id)).toEqual([b.id, a.id]);
    expect(saved.posts[0]!.isSaved).toBe(true);
    expect(await service.unsave(b.id, friend)).toEqual({ isSaved: false });
    expect((await service.listSaved(friend, pageReq)).total).toBe(1);
  });

  it('saved posts that become invisible drop out of the list', async () => {
    const { service, story } = setup();
    const post = await story('public');
    await service.save(post.id, stranger);
    await service.update(post.id, owner, { visibility: 'friends' });
    expect((await service.listSaved(stranger, pageReq)).total).toBe(0);
  });

  it('one report per user per post (409), not on your own post (400)', async () => {
    const { service, story } = setup();
    const post = await story();
    const r = await service.report(post.id, friend, { reason: 'spam', note: 'ads' });
    expect(r).toMatchObject({ postId: post.id, reason: 'spam', note: 'ads', status: 'open' });
    await expect(service.report(post.id, friend, { reason: 'other' })).rejects.toMatchObject({
      statusCode: 409,
      code: 'ALREADY_REPORTED',
    });
    await expect(service.report(post.id, owner, { reason: 'spam' })).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it('admins list reports and update their status', async () => {
    const { service, story } = setup();
    const post = await story();
    const r = await service.report(post.id, friend, { reason: 'scam' });
    const open = await service.listReports('open', pageReq);
    expect(open.reports).toHaveLength(1);
    const updated = await service.updateReportStatus(r.id, 'actioned', admin);
    expect(updated).toMatchObject({ status: 'actioned', reviewedBy: 1 });
    expect((await service.listReports('open', pageReq)).total).toBe(0);
    await expect(service.updateReportStatus(999, 'reviewed', admin)).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});

describe('post service — images', () => {
  it('stores an uploaded image on create (GIF allowed)', async () => {
    const { world, service } = setup();
    const post = await service.create(
      owner,
      { type: 'status', visibility: 'public', description: 'gif!' },
      fakeFile('gif'),
    );
    expect(post.imageUrl).toMatch(/^https:\/\/api\.test\/uploads\/post-images\/\d+\/[\w-]+\.gif$/);
    expect(world.stored.size).toBe(1);
  });

  it('rejects fake images and oversize files without creating a post', async () => {
    const { world, service } = setup();
    const input = { type: 'status' as const, visibility: 'public' as const, description: 'x' };
    await expect(service.create(owner, input, fakeFile('text'))).rejects.toMatchObject({
      statusCode: 415,
    });
    await expect(
      service.create(owner, input, fakeFile('png', 15 * 1024 * 1024 + 1)),
    ).rejects.toMatchObject({
      statusCode: 413,
    });
    expect(world.posts.size).toBe(0);
  });

  it('replacing or removing an image deletes the old stored file; foreign URLs are left alone', async () => {
    const { world, service, story } = setup();
    const post = await story();
    const first = await service.setImage(post.id, owner, fakeFile('png'));
    const firstKey = first.imageUrl!.replace('https://api.test/uploads/', '');
    const second = await service.setImage(post.id, owner, fakeFile('jpg'));
    expect(world.deletedKeys).toEqual([firstKey]);
    await service.update(post.id, owner, { imageUrl: null });
    expect(world.deletedKeys).toHaveLength(2);
    expect((await service.getById(post.id, owner)).imageUrl).toBeNull();
    expect(second.imageUrl).not.toBe(first.imageUrl);

    world.posts.get(post.id)!.imageUrl = 'https://legacy.example.com/users/7/a.jpg';
    await service.removeImage(post.id, owner);
    expect(world.deletedKeys).toHaveLength(2);
  });

  it('non-owners cannot change the image; deleting a post deletes its file', async () => {
    const { world, service, story } = setup();
    const post = await story();
    await expect(service.setImage(post.id, stranger, fakeFile('png'))).rejects.toMatchObject({
      statusCode: 404,
    });
    await service.setImage(post.id, owner, fakeFile('png'));
    await service.delete(post.id, owner);
    expect(world.deletedKeys).toHaveLength(1);
  });
});

describe('post service — video media', () => {
  it('stores an uploaded mp4 on create and reports mediaType video', async () => {
    const { world, service } = setup();
    const post = await service.create(
      owner,
      { type: 'status', visibility: 'public', description: 'clip' },
      fakeFile('mp4'),
    );
    expect(post.mediaType).toBe('video');
    expect(post.imageUrl).toMatch(/^https:\/\/api\.test\/uploads\/post-videos\/\d+\/[\w-]+\.mp4$/);
    expect(world.stored.size).toBe(1);
    // Retrieval round-trips the same mediaType.
    const fetched = await service.getById(post.id, owner);
    expect(fetched.mediaType).toBe('video');
  });

  it('accepts mov and webm signatures', async () => {
    const { service } = setup();
    for (const kind of ['mov', 'webm'] as const) {
      const post = await service.create(
        owner,
        { type: 'status', visibility: 'public', description: `via ${kind}` },
        fakeFile(kind),
      );
      expect(post.mediaType).toBe('video');
    }
  });

  it('rejects a file with video MIME but non-video content', async () => {
    const { world, service } = setup();
    await expect(
      service.create(
        owner,
        { type: 'status', visibility: 'public', description: 'x' },
        fakeFile('fakevideo'),
      ),
    ).rejects.toMatchObject({ statusCode: 415 });
    expect(world.posts.size).toBe(0);
  });

  it('rejects a video over 200 MB but still allows smaller videos', async () => {
    const { world, service } = setup();
    const input = { type: 'status' as const, visibility: 'public' as const, description: 'x' };
    // size field over the cap → 413 without allocating a real 200 MB buffer
    const oversized = fakeFile('mp4');
    oversized.size = 200 * 1024 * 1024 + 1;
    await expect(service.create(owner, input, oversized)).rejects.toMatchObject({
      statusCode: 413,
    });
    const ok = await service.create(owner, input, fakeFile('mp4', 60 * 1024 * 1024));
    expect(ok.mediaType).toBe('video');
    expect(world.posts.size).toBe(1);
  });

  it('stores a disk-buffered video via file.path — no memory buffer needed', async () => {
    const { world, service } = setup();
    const dir = await mkdtemp(join(tmpdir(), 'wt-up-'));
    const file = fakeFile('mp4');
    const tmpPath = join(dir, 'upload');
    await writeFile(tmpPath, file.buffer);
    const diskFile = { ...file, buffer: Buffer.alloc(0), path: tmpPath, size: file.buffer.length };

    const post = await service.create(
      owner,
      { type: 'status', visibility: 'public', description: 'disk clip' },
      diskFile,
    );
    expect(post.mediaType).toBe('video');
    expect(post.imageUrl).toContain('/post-videos/');
    // temp file consumed/cleaned up
    await expect(access(tmpPath)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(world.stored.size).toBe(1);
  });

  it('cleans the temp file when a disk-buffered upload fails validation', async () => {
    const { world, service } = setup();
    const dir = await mkdtemp(join(tmpdir(), 'wt-up-'));
    const file = fakeFile('fakevideo');
    const tmpPath = join(dir, 'upload');
    await writeFile(tmpPath, file.buffer);
    const diskFile = { ...file, buffer: Buffer.alloc(0), path: tmpPath, size: file.buffer.length };

    await expect(
      service.create(
        owner,
        { type: 'status', visibility: 'public', description: 'x' },
        diskFile,
      ),
    ).rejects.toMatchObject({ statusCode: 415 });
    await expect(access(tmpPath)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(world.posts.size).toBe(0);
  });

  it('setImage swaps image ↔ video and keeps mediaType correct', async () => {
    const { world, service, story } = setup();
    const post = await story();
    const withImage = await service.setImage(post.id, owner, fakeFile('png'));
    expect(withImage.mediaType).toBe('image');
    const withVideo = await service.setImage(post.id, owner, fakeFile('mp4'));
    expect(withVideo.mediaType).toBe('video');
    expect(withVideo.imageUrl).toContain('/post-videos/');
    expect(world.deletedKeys).toHaveLength(1); // old image removed
  });

  it('image posts keep mediaType image — existing behaviour unchanged', async () => {
    const { service } = setup();
    const post = await service.create(
      owner,
      { type: 'status', visibility: 'public', description: 'img' },
      fakeFile('jpg'),
    );
    expect(post.mediaType).toBe('image');
    expect(post.imageUrl).toContain('/post-images/');
  });

  it('setImage(expectedType) enforces the dedicated photo/video endpoints', async () => {
    const { service, story } = setup();
    const post = await story();

    // photo endpoint accepts images, stores to post-images/
    const photo = await service.setImage(post.id, owner, fakeFile('png'), 'image');
    expect(photo.mediaType).toBe('image');
    expect(photo.imageUrl).toContain('/post-images/');

    // video endpoint accepts videos, stores to post-videos/
    const video = await service.setImage(post.id, owner, fakeFile('mp4'), 'video');
    expect(video.mediaType).toBe('video');
    expect(video.imageUrl).toContain('/post-videos/');

    // wrong type for the endpoint → 415 both ways
    await expect(
      service.setImage(post.id, owner, fakeFile('mp4'), 'image'),
    ).rejects.toMatchObject({ statusCode: 415 });
    await expect(
      service.setImage(post.id, owner, fakeFile('png'), 'video'),
    ).rejects.toMatchObject({ statusCode: 415 });

    // omitted expectedType keeps the generic either-type behaviour
    const generic = await service.setImage(post.id, owner, fakeFile('jpg'));
    expect(generic.mediaType).toBe('image');
  });
});
