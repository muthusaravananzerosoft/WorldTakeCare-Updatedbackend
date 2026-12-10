import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { methodOverrideMiddleware } from '../src/middleware/method-override.middleware.js';
import type { Request, Response } from 'express';

function run(req: Partial<Request>) {
  const next = vi.fn();
  methodOverrideMiddleware(req as Request, {} as Response, next);
  return next;
}

const fakeReq = (method: string, header?: string, query?: Record<string, string>) =>
  ({
    method,
    query: query ?? {},
    get: (name: string) => (name === 'X-HTTP-Method-Override' ? header : undefined),
  }) as Partial<Request>;

describe('methodOverrideMiddleware', () => {
  it('rewrites POST to the overridden method', () => {
    const req = fakeReq('POST', 'DELETE');
    const next = run(req);
    expect(req.method).toBe('DELETE');
    expect(next).toHaveBeenCalled();
  });

  it('supports ?_method= as a fallback', () => {
    const req = fakeReq('POST', undefined, { _method: 'patch' });
    run(req);
    expect(req.method).toBe('PATCH');
  });

  it('leaves GET/PUT and unknown overrides untouched', () => {
    const get = fakeReq('GET', 'DELETE');
    run(get);
    expect(get.method).toBe('GET');
    const bad = fakeReq('POST', 'OPTIONS');
    run(bad);
    expect(bad.method).toBe('POST');
  });
});

describe('POST + X-HTTP-Method-Override against the real router', () => {
  const app = createApp();

  it('reaches a DELETE route as DELETE (401 = routed, not 404)', async () => {
    // DELETE /posts/:id/comments/:commentId exists; bare POST does not.
    const res = await request(app)
      .post('/api/v1/posts/1/comments/2')
      .set('X-HTTP-Method-Override', 'DELETE');
    expect(res.status).toBe(401);
  });

  it('without the header the same POST is a route-miss (404)', async () => {
    const res = await request(app).post('/api/v1/posts/1/comments/2');
    expect(res.status).toBe(404);
  });
});
