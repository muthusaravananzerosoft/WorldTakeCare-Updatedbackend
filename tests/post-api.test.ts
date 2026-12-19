import request from 'supertest';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { databaseClient } from '../src/database/client.js';
import { configureTokenVerifier } from '../src/middleware/auth.middleware.js';

const app = createApp();
const auth = { Authorization: 'Bearer user-12' };

beforeAll(() => {
  configureTokenVerifier((token) => {
    if (token !== 'user-12') throw new Error('bad token');
    return { id: 12, role: 'member' };
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('/api/v1/posts auth', () => {
  it.each([
    ['post', '/api/v1/posts'],
    ['patch', '/api/v1/posts/1'],
    ['delete', '/api/v1/posts/1'],
    ['get', '/api/v1/posts/saved'],
    ['get', '/api/v1/posts/reports'],
    ['patch', '/api/v1/posts/reports/1'],
    ['post', '/api/v1/posts/1/image'],
    ['delete', '/api/v1/posts/1/image'],
    ['put', '/api/v1/posts/1/like'],
    ['delete', '/api/v1/posts/1/like'],
    ['put', '/api/v1/posts/1/save'],
    ['delete', '/api/v1/posts/1/save'],
    ['post', '/api/v1/posts/1/report'],
    ['post', '/api/v1/posts/1/comments'],
    ['post', '/api/v1/posts/1/comments/2/replies'],
    ['patch', '/api/v1/posts/1/comments/2'],
    ['delete', '/api/v1/posts/1/comments/2'],
    ['put', '/api/v1/posts/1/comments/2/like'],
    ['delete', '/api/v1/posts/1/comments/2/like'],
  ] as const)('%s %s requires a Bearer token', async (method, path) => {
    const res = await request(app)[method](path);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('admin report endpoints are forbidden for members', async () => {
    const res = await request(app).get('/api/v1/posts/reports').set(auth);
    expect(res.status).toBe(403);
  });
});

describe('/api/v1/posts validation (no database touched)', () => {
  const noDb = () => {
    const query = vi.spyOn(databaseClient, 'query');
    const execute = vi.spyOn(databaseClient, 'execute');
    return () => {
      expect(query).not.toHaveBeenCalled();
      expect(execute).not.toHaveBeenCalled();
    };
  };

  it('rejects an external imageUrl on create and update', async () => {
    const check = noDb();
    const create = await request(app).post('/api/v1/posts').set(auth).send({
      title: 'Trip',
      description: 'Body',
      publishedDate: '2026-11-19',
      imageUrl: 'https://example.com/x.jpg',
    });
    expect(create.status).toBe(400);
    expect(create.body.error.code).toBe('VALIDATION_ERROR');
    expect(JSON.stringify(create.body)).toContain('upload the file');
    const patch = await request(app)
      .patch('/api/v1/posts/1')
      .set(auth)
      .send({ imageUrl: 'https://x.y/z.png' });
    expect(patch.status).toBe(400);
    check();
  });

  it('a story needs title + publishedDate; a status needs a description ≤ 5000', async () => {
    const check = noDb();
    expect(
      (await request(app).post('/api/v1/posts').set(auth).send({ description: 'no title' })).status,
    ).toBe(400);
    expect(
      (await request(app).post('/api/v1/posts').set(auth).send({ type: 'status' })).status,
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/api/v1/posts')
          .set(auth)
          .send({ type: 'status', description: 'x'.repeat(5001) })
      ).status,
    ).toBe(400);
    expect(
      (await request(app).post('/api/v1/posts').set(auth).send({ type: 'reel', description: 'x' }))
        .status,
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/api/v1/posts')
          .set(auth)
          .send({ type: 'status', description: 'x', visibility: 'all' })
      ).status,
    ).toBe(400);
    check();
  });

  it('accepts the source filter and passes it to the feed query', async () => {
    const query = vi
      .spyOn(databaseClient, 'query')
      .mockResolvedValueOnce([] as never) // page rows
      .mockResolvedValueOnce([{ total: 0 }] as never); // count
    const res = await request(app).get('/api/v1/posts?source=admin');
    expect(res.status).toBe(200);
    const params = query.mock.calls[0]![1] as unknown[];
    expect(params).toContain('admin');
    expect(String(query.mock.calls[0]![0])).toContain('p.source = ?');
  });

  it('multipart create needs valid JSON in the post field', async () => {
    const res = await request(app).post('/api/v1/posts').set(auth).field('post', '{bad json');
    expect(res.status).toBe(400);
  });

  it('rejects disallowed upload types', async () => {
    const res = await request(app)
      .post('/api/v1/posts/1/image')
      .set(auth)
      .attach('image', Buffer.from('%PDF-1.4'), {
        filename: 'x.pdf',
        contentType: 'application/pdf',
      });
    expect(res.status).toBe(415);
  });

  it('type is immutable and PATCH needs a field', async () => {
    const check = noDb();
    expect(
      (await request(app).patch('/api/v1/posts/1').set(auth).send({ type: 'status' })).status,
    ).toBe(400);
    expect((await request(app).patch('/api/v1/posts/1').set(auth).send({})).status).toBe(400);
    check();
  });

  it('validates list, comments and report queries/bodies', async () => {
    const check = noDb();
    expect((await request(app).get('/api/v1/posts?feed=everyone')).status).toBe(400);
    expect((await request(app).get('/api/v1/posts?type=reel')).status).toBe(400);
    expect((await request(app).get('/api/v1/posts?source=bogus')).status).toBe(400);
    expect((await request(app).get('/api/v1/posts?userId=abc')).status).toBe(400);
    expect((await request(app).get('/api/v1/posts?limit=500')).status).toBe(400);
    expect((await request(app).get('/api/v1/posts/1/comments?sort=random')).status).toBe(400);
    expect((await request(app).get('/api/v1/posts/x')).status).toBe(400);
    expect(
      (await request(app).post('/api/v1/posts/1/report').set(auth).send({ reason: 'boring' }))
        .status,
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/api/v1/posts/1/report')
          .set(auth)
          .send({ reason: 'spam', note: 'x'.repeat(501) })
      ).status,
    ).toBe(400);
    expect(
      (await request(app).post('/api/v1/posts/1/comments').set(auth).send({ comment: '' })).status,
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/api/v1/posts/1/comments')
          .set(auth)
          .send({ comment: 'hi', parentId: 'x' })
      ).status,
    ).toBe(400);
    check();
  });
});
