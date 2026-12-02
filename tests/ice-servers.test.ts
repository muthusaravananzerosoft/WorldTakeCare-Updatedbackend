import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { buildIceServers } from '../src/services/call.service.js';

describe('buildIceServers', () => {
  it('returns Google STUN by default and no TURN', () => {
    expect(buildIceServers({ STUN_URLS: 'stun:stun.l.google.com:19302' })).toEqual([
      { urls: ['stun:stun.l.google.com:19302'] },
    ]);
  });

  it('adds TURN from env with credentials', () => {
    expect(
      buildIceServers({
        STUN_URLS: 'stun:stun.l.google.com:19302',
        TURN_URLS: 'turn:relay.example.com:80, turns:relay.example.com:443?transport=tcp',
        TURN_USERNAME: 'u',
        TURN_CREDENTIAL: 'p',
      })[1],
    ).toEqual({
      urls: ['turn:relay.example.com:80', 'turns:relay.example.com:443?transport=tcp'],
      username: 'u',
      credential: 'p',
    });
  });
});

describe('chat/calls/presence REST auth', () => {
  const app = createApp();
  it.each([
    '/api/v1/chat/conversations',
    '/api/v1/calls/ice-servers',
    '/api/v1/calls/history',
    '/api/v1/presence?userIds=1',
  ])('%s requires a token', async (path) => {
    const res = await request(app).get(path);
    expect(res.status).toBe(401);
  });
});
