import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { configureTokenVerifier } from '../src/middleware/auth.middleware.js';

const app = createApp();
const memberAuth = { Authorization: 'Bearer member-1' };

beforeAll(() => {
  configureTokenVerifier((token) => {
    if (token === 'member-1') return { id: 1, role: 'member' };
    throw new Error('bad token');
  });
});

describe('/api/v1/admin auth + role gate', () => {
  it.each([
    ['get', '/api/v1/admin/stats'],
    ['get', '/api/v1/admin/members'],
    ['get', '/api/v1/admin/members/5'],
    ['post', '/api/v1/admin/members/5/suspend'],
    ['post', '/api/v1/admin/members/5/unsuspend'],
    ['post', '/api/v1/admin/members/5/delete'],
    ['post', '/api/v1/admin/members/5/restore'],
    ['post', '/api/v1/admin/members/5/activate'],
    ['put', '/api/v1/admin/members/5/role'],
    ['get', '/api/v1/admin/contact-messages'],
    ['post', '/api/v1/admin/contact-messages/3/read'],
    ['post', '/api/v1/admin/contact-messages/3/unread'],
    ['delete', '/api/v1/admin/contact-messages/3'],
    ['get', '/api/v1/admin/reports'],
    ['post', '/api/v1/admin/reports/2/resolve'],
    ['get', '/api/v1/admin/interests'],
    ['delete', '/api/v1/admin/interests/9'],
    ['post', '/api/v1/admin/interests/9/delete'],
    ['get', '/api/v1/admin/posts'],
    ['post', '/api/v1/admin/posts'],
    ['delete', '/api/v1/admin/posts/9'],
    ['delete', '/api/v1/admin/comments/9'],
  ] as const)('%s %s requires a Bearer token', async (method, path) => {
    const res = await request(app)[method](path);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it.each([
    ['get', '/api/v1/admin/stats'],
    ['get', '/api/v1/admin/members'],
    ['get', '/api/v1/admin/contact-messages'],
    ['get', '/api/v1/admin/reports'],
  ] as const)('%s %s is forbidden for members', async (method, path) => {
    const res = await request(app)[method](path).set(memberAuth);
    expect(res.status).toBe(403);
  });

  it('rejects a bad role body before touching the service', async () => {
    const res = await request(app)
      .put('/api/v1/admin/members/5/role')
      .set(memberAuth)
      .send({ role: 'superuser' });
    // Member hits the role gate first → 403 (never reaches validation).
    expect(res.status).toBe(403);
  });
});
