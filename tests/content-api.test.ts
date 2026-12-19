import request from 'supertest';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { databaseClient } from '../src/database/client.js';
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

/** content_pages row shape as mysql2 returns it. */
const ROW = {
  page_id: 1,
  slug: 'about-us',
  title: 'About Us',
  body_html: '<h3>Welcome to WorldTaker</h3>',
  image: null,
  published: 1,
  view_count: 42,
  created_by: null,
  updated_by: null,
  created_at: new Date('2026-12-19T00:00:00Z'),
  updated_at: new Date('2026-12-19T00:00:00Z'),
};

describe('GET /api/v1/content — public', () => {
  it('module info needs no auth', async () => {
    const res = await request(app).get('/api/v1/content');
    expect(res.status).toBe(200);
    expect(res.body.data.service).toBe('content');
  });

  it('lists published pages without auth or bodies', async () => {
    vi.spyOn(databaseClient, 'query').mockResolvedValueOnce([ROW] as never);
    const res = await request(app).get('/api/v1/content/pages');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.pages[0]).toMatchObject({ slug: 'about-us', title: 'About Us' });
    expect(res.body.data.pages[0]).not.toHaveProperty('bodyHtml');
  });

  it('returns a published page by slug', async () => {
    vi.spyOn(databaseClient, 'query').mockResolvedValueOnce([ROW] as never);
    const res = await request(app).get('/api/v1/content/pages/about-us');
    expect(res.status).toBe(200);
    expect(res.body.data.page).toMatchObject({
      slug: 'about-us',
      title: 'About Us',
      bodyHtml: '<h3>Welcome to WorldTaker</h3>',
      viewCount: 42,
    });
  });

  it('404s when the slug is missing or unpublished', async () => {
    vi.spyOn(databaseClient, 'query').mockResolvedValueOnce([] as never);
    const res = await request(app).get('/api/v1/content/pages/nope');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('400s on a malformed slug', async () => {
    const res = await request(app).get('/api/v1/content/pages/Bad_Slug');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('/api/v1/admin/content/pages — auth gate', () => {
  it.each([
    ['get', '/api/v1/admin/content/pages'],
    ['post', '/api/v1/admin/content/pages'],
    ['get', '/api/v1/admin/content/pages/1'],
    ['put', '/api/v1/admin/content/pages/1'],
    ['post', '/api/v1/admin/content/pages/1'],
    ['post', '/api/v1/admin/content/pages/1/publish'],
    ['post', '/api/v1/admin/content/pages/1/unpublish'],
    ['delete', '/api/v1/admin/content/pages/1'],
    ['post', '/api/v1/admin/content/pages/1/delete'],
  ] as const)('%s %s requires a Bearer token', async (method, path) => {
    const res = await request(app)[method](path);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it.each([
    ['get', '/api/v1/admin/content/pages'],
    ['post', '/api/v1/admin/content/pages'],
    ['put', '/api/v1/admin/content/pages/1'],
    ['delete', '/api/v1/admin/content/pages/1'],
  ] as const)('%s %s is forbidden for members', async (method, path) => {
    const res = await request(app)[method](path).set(memberAuth);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });
});

describe('/api/v1/admin/content/pages — validation', () => {
  it('rejects an invalid slug on create', async () => {
    const res = await request(app)
      .post('/api/v1/admin/content/pages')
      .set(adminAuth)
      .send({ slug: 'Bad Slug!', title: 'T', bodyHtml: '<p>x</p>' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects an empty update body', async () => {
    const res = await request(app)
      .put('/api/v1/admin/content/pages/1')
      .set(adminAuth)
      .send({});
    expect(res.status).toBe(400);
  });

  it('rejects a non-numeric id', async () => {
    const res = await request(app).get('/api/v1/admin/content/pages/abc').set(adminAuth);
    expect(res.status).toBe(400);
  });
});

describe('/api/v1/admin/content/pages — CRUD', () => {
  it('lists pages with filters + pagination', async () => {
    const query = vi
      .spyOn(databaseClient, 'query')
      .mockResolvedValueOnce([ROW] as never) // page rows
      .mockResolvedValueOnce([{ total: 1 }] as never); // count
    const res = await request(app)
      .get('/api/v1/admin/content/pages?q=about&published=true&page=1&limit=10')
      .set(adminAuth);
    expect(res.status).toBe(200);
    expect(res.body.data.pages[0]).toMatchObject({ id: 1, slug: 'about-us', published: true });
    expect(res.body.data.total).toBe(1);
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('gets a page by id for editing', async () => {
    vi.spyOn(databaseClient, 'query').mockResolvedValueOnce([ROW] as never);
    const res = await request(app).get('/api/v1/admin/content/pages/1').set(adminAuth);
    expect(res.status).toBe(200);
    expect(res.body.data.page.bodyHtml).toBe('<h3>Welcome to WorldTaker</h3>');
  });

  it('creates a page (201) and sanitizes the body', async () => {
    const query = vi.spyOn(databaseClient, 'query');
    query
      .mockResolvedValueOnce([{ total: 0 }] as never) // slugExists
      .mockResolvedValueOnce([{ ...ROW, page_id: 7, slug: 'new-page' }] as never); // requirePage
    const execute = vi
      .spyOn(databaseClient, 'execute')
      .mockResolvedValueOnce({ insertId: 7, affectedRows: 1 } as never);

    const res = await request(app)
      .post('/api/v1/admin/content/pages')
      .set(adminAuth)
      .send({
        slug: 'new-page',
        title: 'New Page',
        bodyHtml: '<p>ok</p><script>alert(1)</script>',
      });

    expect(res.status).toBe(201);
    expect(res.body.data.page).toMatchObject({ id: 7, slug: 'new-page' });
    // The stored INSERT must carry sanitized HTML.
    const insertSql = String(execute.mock.calls[0]![0]);
    const insertParams = execute.mock.calls[0]![1] as unknown[];
    expect(insertSql).toContain('INSERT INTO content_pages');
    expect(String(insertParams[2])).not.toContain('<script');
    expect(String(insertParams[2])).toContain('<p>ok</p>');
    expect(insertParams[4]).toBe(99); // created_by = acting admin
  });

  it('409s when creating a duplicate slug', async () => {
    vi.spyOn(databaseClient, 'query').mockResolvedValueOnce([{ total: 1 }] as never);
    const res = await request(app)
      .post('/api/v1/admin/content/pages')
      .set(adminAuth)
      .send({ slug: 'about-us', title: 'X', bodyHtml: '<p>x</p>' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
  });

  it('updates a page via PUT and the POST alias', async () => {
    for (const method of ['put', 'post'] as const) {
      const query = vi.spyOn(databaseClient, 'query');
      query
        .mockResolvedValueOnce([ROW] as never) // findById
        .mockResolvedValueOnce([{ ...ROW, title: 'About Us v2' }] as never); // requirePage
      const execute = vi
        .spyOn(databaseClient, 'execute')
        .mockResolvedValueOnce({ affectedRows: 1 } as never);

      const res = await request(app)[method]('/api/v1/admin/content/pages/1')
        .set(adminAuth)
        .send({ title: 'About Us v2' });

      expect(res.status).toBe(200);
      expect(res.body.data.page.title).toBe('About Us v2');
      const params = execute.mock.calls[0]![1] as unknown[];
      expect(params.at(-2)).toBe(99); // updated_by = acting admin
      expect(params.at(-1)).toBe(1); // WHERE page_id = ?
      vi.restoreAllMocks();
    }
  });

  it('404s updating a missing page', async () => {
    vi.spyOn(databaseClient, 'query').mockResolvedValueOnce([] as never);
    const res = await request(app)
      .put('/api/v1/admin/content/pages/55')
      .set(adminAuth)
      .send({ title: 'x' });
    expect(res.status).toBe(404);
  });

  it('publishes and unpublishes', async () => {
    // publish: findById (published=0), setPublished, requirePage (published=1)
    const query = vi.spyOn(databaseClient, 'query');
    query
      .mockResolvedValueOnce([{ ...ROW, published: 0 }] as never)
      .mockResolvedValueOnce([ROW] as never)
      // unpublish: findById (published=1), setPublished, requirePage (published=0)
      .mockResolvedValueOnce([ROW] as never)
      .mockResolvedValueOnce([{ ...ROW, published: 0 }] as never);
    vi.spyOn(databaseClient, 'execute').mockResolvedValue({ affectedRows: 1 } as never);

    const pub = await request(app)
      .post('/api/v1/admin/content/pages/1/publish')
      .set(adminAuth);
    expect(pub.status).toBe(200);
    expect(pub.body.data.changed).toBe(true);
    expect(pub.body.data.page.published).toBe(true);

    const unpub = await request(app)
      .post('/api/v1/admin/content/pages/1/unpublish')
      .set(adminAuth);
    expect(unpub.status).toBe(200);
    expect(unpub.body.data.page.published).toBe(false);
  });

  it('deletes via DELETE and the POST alias', async () => {
    for (const method of ['delete', 'post'] as const) {
      const path =
        method === 'delete'
          ? '/api/v1/admin/content/pages/1'
          : '/api/v1/admin/content/pages/1/delete';
      vi.spyOn(databaseClient, 'query').mockResolvedValueOnce([ROW] as never);
      vi.spyOn(databaseClient, 'execute').mockResolvedValueOnce({ affectedRows: 1 } as never);

      const res = await request(app)[method](path).set(adminAuth);
      expect(res.status).toBe(200);
      expect(res.body.data.deleted).toBe(true);
      vi.restoreAllMocks();
    }
  });

  it('404s deleting a missing page', async () => {
    vi.spyOn(databaseClient, 'query').mockResolvedValueOnce([] as never);
    const res = await request(app).delete('/api/v1/admin/content/pages/55').set(adminAuth);
    expect(res.status).toBe(404);
  });
});
