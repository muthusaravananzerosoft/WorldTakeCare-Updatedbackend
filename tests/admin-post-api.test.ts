import request from 'supertest';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { databaseClient } from '../src/database/client.js';
import { localDiskStorage } from '../src/integrations/storage/local-disk-storage.js';
import { configureTokenVerifier } from '../src/middleware/auth.middleware.js';

const app = createApp();
const adminAuth = { Authorization: 'Bearer admin-1' };
const memberAuth = { Authorization: 'Bearer member-1' };

beforeAll(() => {
  configureTokenVerifier((token) => {
    if (token === 'admin-1') return { id: 99, role: 'admin' };
    if (token === 'member-1') return { id: 1, role: 'member' };
    throw new Error('bad token');
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** posts row as mysql2 returns it (POST_SELECT columns incl. author join). */
const POST_ROW = {
  post_id: 42,
  user_id: 99,
  type: 'story',
  visibility: 'public',
  source: 'admin',
  title: 'Admin trip',
  description: 'Body',
  image_url: null,
  media_type: null,
  published_date: '2026-12-19',
  reading_time_min: 1,
  created_at: new Date('2026-12-19T00:00:00Z'),
  updated_at: new Date('2026-12-19T00:00:00Z'),
  fname: 'Admin',
  lname: 'User',
  username: 'admin',
  author_role: 'admin',
  author_roles: 1,
  author_image: null,
  comment_count: 0,
  like_count: 0,
  is_liked: 0,
  is_saved: 0,
};

const STORY = {
  type: 'story',
  title: 'Admin trip',
  description: 'Body',
  publishedDate: '2026-12-19',
};

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
// '....ftypisom....' — ISO-BMFF mp4 signature
const MP4 = Buffer.from([
  0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0,
]);

describe('GET /api/v1/admin/posts — the posts manager', () => {
  it('requires a Bearer token and an admin role', async () => {
    expect((await request(app).get('/api/v1/admin/posts')).status).toBe(401);
    expect((await request(app).get('/api/v1/admin/posts').set(memberAuth)).status).toBe(403);
  });

  it('lists posts authored by any admin account', async () => {
    const query = vi
      .spyOn(databaseClient, 'query')
      .mockResolvedValueOnce([POST_ROW] as never) // page rows
      .mockResolvedValueOnce([{ total: 1 }] as never); // count
    const res = await request(app).get('/api/v1/admin/posts').set(adminAuth);
    expect(res.status).toBe(200);
    expect(res.body.data.posts[0]).toMatchObject({ id: 42, source: 'admin' });
    expect(res.body.data.total).toBe(1);
    // SQL must restrict to admin authors — not just the caller's own posts.
    expect(String(query.mock.calls[0]![0])).toContain("u.role = 'admin'");
  });

  it('rejects bad filters', async () => {
    expect((await request(app).get('/api/v1/admin/posts?source=bogus').set(adminAuth)).status).toBe(
      400,
    );
    expect((await request(app).get('/api/v1/admin/posts?type=reel').set(adminAuth)).status).toBe(
      400,
    );
  });
});

describe('POST /api/v1/admin/posts — auth gate', () => {
  it('requires a Bearer token', async () => {
    const res = await request(app).post('/api/v1/admin/posts').send(STORY);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('is forbidden for members', async () => {
    const execute = vi.spyOn(databaseClient, 'execute');
    const res = await request(app).post('/api/v1/admin/posts').set(memberAuth).send(STORY);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
    expect(execute).not.toHaveBeenCalled();
  });
});

describe('POST /api/v1/admin/posts — validation (same rules as POST /posts)', () => {
  it('rejects a story without a title', async () => {
    const res = await request(app)
      .post('/api/v1/admin/posts')
      .set(adminAuth)
      .send({ description: 'no title' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects unknown types and external imageUrl', async () => {
    const bad = await request(app)
      .post('/api/v1/admin/posts')
      .set(adminAuth)
      .send({ type: 'reel', description: 'x' });
    expect(bad.status).toBe(400);
    const url = await request(app)
      .post('/api/v1/admin/posts')
      .set(adminAuth)
      .send({ ...STORY, imageUrl: 'https://example.com/x.jpg' });
    expect(url.status).toBe(400);
    expect(JSON.stringify(url.body)).toContain('upload the file');
  });

  it('rejects a bad JSON payload in the multipart post field', async () => {
    const res = await request(app)
      .post('/api/v1/admin/posts')
      .set(adminAuth)
      .field('post', '{bad json');
    expect(res.status).toBe(400);
  });

  it('rejects image + video together and disallowed file types', async () => {
    const both = await request(app)
      .post('/api/v1/admin/posts')
      .set(adminAuth)
      .field('post', JSON.stringify(STORY))
      .attach('image', PNG, { filename: 'x.png', contentType: 'image/png' })
      .attach('video', MP4, { filename: 'x.mp4', contentType: 'video/mp4' });
    expect(both.status).toBe(400);
    expect(JSON.stringify(both.body)).toContain('not both');

    const pdf = await request(app)
      .post('/api/v1/admin/posts')
      .set(adminAuth)
      .field('post', JSON.stringify(STORY))
      .attach('image', Buffer.from('%PDF-1.4'), {
        filename: 'x.pdf',
        contentType: 'application/pdf',
      });
    expect(pdf.status).toBe(415);
  });
});

describe('POST /api/v1/admin/posts — create', () => {
  it('creates a text-only story marked source=admin (JSON body)', async () => {
    const execute = vi
      .spyOn(databaseClient, 'execute')
      .mockResolvedValueOnce({ insertId: 42, affectedRows: 1 } as never);
    vi.spyOn(databaseClient, 'query').mockResolvedValueOnce([POST_ROW] as never);

    const res = await request(app).post('/api/v1/admin/posts').set(adminAuth).send(STORY);

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      id: 42,
      type: 'story',
      source: 'admin',
      isOwner: true,
      author: { id: 99, role: 'admin' },
    });
    const insertSql = String(execute.mock.calls[0]![0]);
    const insertParams = execute.mock.calls[0]![1] as unknown[];
    expect(insertSql).toContain('INSERT INTO posts');
    expect(insertParams[0]).toBe(99); // admin user id
    expect(insertParams.at(-1)).toBe('admin'); // source marker
  });

  it('creates a status post with an image in one multipart request', async () => {
    const execute = vi
      .spyOn(databaseClient, 'execute')
      .mockResolvedValue({ insertId: 42, affectedRows: 1 } as never);
    vi.spyOn(databaseClient, 'query').mockResolvedValueOnce([
      { ...POST_ROW, type: 'status', title: null, image_url: 'https://api.test/uploads/post-images/42/x.png', media_type: 'image' },
    ] as never);
    vi.spyOn(localDiskStorage, 'putFile').mockResolvedValue({
      key: 'post-images/42/x.png',
      url: 'https://api.test/uploads/post-images/42/x.png',
      contentType: 'image/png',
      sizeBytes: PNG.length,
    });

    const res = await request(app)
      .post('/api/v1/admin/posts')
      .set(adminAuth)
      .field('post', JSON.stringify({ type: 'status', description: 'Landed!' }))
      .attach('image', PNG, { filename: 'x.png', contentType: 'image/png' });

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      type: 'status',
      source: 'admin',
      mediaType: 'image',
      imageUrl: 'https://api.test/uploads/post-images/42/x.png',
    });
    // INSERT + UPDATE image_url/media_type
    expect(execute).toHaveBeenCalledTimes(2);
  });

  it('creates a post with a video through the same endpoint', async () => {
    const execute = vi
      .spyOn(databaseClient, 'execute')
      .mockResolvedValue({ insertId: 42, affectedRows: 1 } as never);
    vi.spyOn(databaseClient, 'query').mockResolvedValueOnce([
      { ...POST_ROW, image_url: 'https://api.test/uploads/post-videos/42/x.mp4', media_type: 'video' },
    ] as never);
    vi.spyOn(localDiskStorage, 'putFile').mockResolvedValue({
      key: 'post-videos/42/x.mp4',
      url: 'https://api.test/uploads/post-videos/42/x.mp4',
      contentType: 'video/mp4',
      sizeBytes: MP4.length,
    });

    const res = await request(app)
      .post('/api/v1/admin/posts')
      .set(adminAuth)
      .field('post', JSON.stringify(STORY))
      .attach('video', MP4, { filename: 'x.mp4', contentType: 'video/mp4' });

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ source: 'admin', mediaType: 'video' });
    expect(res.body.data.imageUrl).toContain('post-videos/');
    expect(execute).toHaveBeenCalledTimes(2);
  });

  it('rejects a file whose signature does not match its declared type', async () => {
    const res = await request(app)
      .post('/api/v1/admin/posts')
      .set(adminAuth)
      .field('post', JSON.stringify(STORY))
      .attach('image', Buffer.from('<?php echo 1; ?>'), {
        filename: 'x.png',
        contentType: 'image/png',
      });
    expect(res.status).toBe(415);
    expect(res.body.error.code).toBe('UNSUPPORTED_FILE_TYPE');
  });
});
