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

describe('/api/v1/friends auth', () => {
  it.each([
    ['get', '/api/v1/friends'],
    ['get', '/api/v1/friends/counts'],
    ['get', '/api/v1/friends/status/5'],
    ['get', '/api/v1/friends/requests/incoming'],
    ['get', '/api/v1/friends/requests/outgoing'],
    ['post', '/api/v1/friends/requests'],
    ['post', '/api/v1/friends/requests/seen'],
    ['post', '/api/v1/friends/requests/5/accept'],
    ['post', '/api/v1/friends/requests/5/decline'],
    ['delete', '/api/v1/friends/requests/5'],
    ['delete', '/api/v1/friends/5'],
  ] as const)('%s %s requires a Bearer token', async (method, path) => {
    const res = await request(app)[method](path);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });
});

describe('/api/v1/friends validation', () => {
  it('rejects a non-numeric body userId', async () => {
    const res = await request(app)
      .post('/api/v1/friends/requests')
      .set(auth)
      .send({ userId: 'abc' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects a missing body userId', async () => {
    const res = await request(app).post('/api/v1/friends/requests').set(auth).send({});
    expect(res.status).toBe(400);
  });

  it('rejects bad path ids and paging', async () => {
    expect((await request(app).get('/api/v1/friends/status/0').set(auth)).status).toBe(400);
    expect((await request(app).post('/api/v1/friends/requests/x/accept').set(auth)).status).toBe(
      400,
    );
    expect((await request(app).get('/api/v1/friends?limit=500').set(auth)).status).toBe(400);
    expect((await request(app).get('/api/v1/friends?online=maybe').set(auth)).status).toBe(400);
  });

  it('self request is a 400 before touching the database', async () => {
    const query = vi.spyOn(databaseClient, 'query');
    const res = await request(app).post('/api/v1/friends/requests').set(auth).send({ userId: 12 });
    expect(res.status).toBe(400);
    expect(query).not.toHaveBeenCalled();
  });

  it('returns counts in the standard envelope', async () => {
    vi.spyOn(databaseClient, 'query').mockResolvedValueOnce([
      { friends: 3, incoming: 2, outgoing: 1, unseen: 1 },
    ] as never);
    const res = await request(app).get('/api/v1/friends/counts').set(auth);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      success: true,
      data: { friends: 3, incomingRequests: 2, outgoingRequests: 1, unseenRequests: 1 },
    });
  });
});
