/* eslint-disable @typescript-eslint/no-explicit-any -- loose payload typing keeps this e2e test readable */
import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Server } from 'socket.io';
import { io as connect, type Socket as ClientSocket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppError } from '../src/common/errors/app-error.js';
import { createSocketServer } from '../src/realtime/socket-server.js';
import { realtimeGateway } from '../src/realtime/gateway.js';
import { createCallService, type CallService } from '../src/services/call.service.js';
import { createChatService } from '../src/services/chat.service.js';
import { createPresenceService } from '../src/services/presence.service.js';
import { createRelationshipService } from '../src/services/relationship.service.js';
import { createFakeStore } from './helpers/chat-fakes.js';

/**
 * End-to-end over a real Socket.io server + client with in-memory
 * repositories (no MySQL needed): handshake auth, messaging, receipts,
 * typing, presence and a full call (invite → accept → SDP relay → end).
 */
const users = [
  { id: 12, firstName: 'Mem', lastName: 'Ber' },
  { id: 25, firstName: 'Gui', lastName: 'De' },
  { id: 99, firstName: 'Str', lastName: 'Anger' },
];

type Ack = { ok: boolean; data?: any; error?: { code: string } };

let http: HttpServer;
let io: Server;
let url: string;
let calls: CallService;
let store: ReturnType<typeof createFakeStore>;
const clients: ClientSocket[] = [];

function client(token?: string): ClientSocket {
  const socket = connect(url, {
    auth: token ? { token } : {},
    transports: ['websocket'],
    reconnection: false,
    forceNew: true,
  });
  clients.push(socket);
  return socket;
}

const connected = (s: ClientSocket) =>
  new Promise<void>((resolve, reject) => {
    s.once('session:ready', () => resolve());
    s.once('connect_error', reject);
  });
const once = <T = any>(s: ClientSocket, event: string) =>
  new Promise<T>((resolve) => s.once(event, resolve));
const emit = (s: ClientSocket, event: string, payload?: unknown) =>
  new Promise<Ack>((resolve) => s.emit(event, payload, resolve));

beforeAll(async () => {
  store = createFakeStore(users, [[12, 25]]);
  const relationships = createRelationshipService({ relationships: store.relationships });
  const chat = createChatService({ chat: store.chat, relationships });
  const presence = createPresenceService({ presence: store.presence, relationships });
  calls = createCallService({
    calls: store.calls,
    chatRepo: store.chat,
    chat,
    relationships,
    presence,
    ringTimeoutMs: 300,
    logger: { error: () => undefined },
  });
  http = createServer();
  io = createSocketServer(http, {
    verify: async (token) => {
      const match = /^user-(\d+)$/.exec(token);
      if (!match) throw AppError.unauthorized('bad token');
      return { id: Number(match[1]), role: 'member' };
    },
    loadProfile: (id) => store.relationships.findActiveParty(id),
    chat,
    calls,
    presence,
    relationships,
    logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
  });
  await new Promise<void>((resolve) => http.listen(0, resolve));
  url = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
});

afterAll(async () => {
  for (const c of clients) c.disconnect();
  calls.shutdown();
  realtimeGateway.detach();
  await io.close();
});

describe('Socket.io handshake', () => {
  it('rejects a missing or invalid token', async () => {
    const err = await new Promise<Error>((resolve) => client().once('connect_error', resolve));
    expect(err.message).toMatch(/UNAUTHORIZED/);
    const err2 = await new Promise<Error>((resolve) =>
      client('nope').once('connect_error', resolve),
    );
    expect(err2.message).toMatch(/UNAUTHORIZED/);
  });
});

describe('chat + calls over sockets', () => {
  let member: ClientSocket;
  let guide: ClientSocket;
  let stranger: ClientSocket;

  beforeAll(async () => {
    member = client('user-12');
    await connected(member);
    const online = once(member, 'presence:online');
    guide = client('user-25');
    await connected(guide);
    expect(await online).toEqual({ userId: 25 });
    stranger = client('user-99');
    await connected(stranger);
  });

  it('delivers messages with ack, receipts and typing', async () => {
    const incoming = once(guide, 'message:new');
    const ack = await emit(member, 'message:send', {
      toUserId: 25,
      text: 'Hi guide!',
      clientMsgId: 'tmp-1',
    });
    expect(ack.ok).toBe(true);
    expect(ack.data.clientMsgId).toBe('tmp-1');
    const { message } = await incoming;
    expect(message).toMatchObject({ body: 'Hi guide!', senderId: 12 });

    const delivered = once(member, 'message:delivered');
    expect(
      (
        await emit(guide, 'message:delivered', {
          conversationId: message.conversationId,
          messageId: message.id,
        })
      ).ok,
    ).toBe(true);
    expect(await delivered).toMatchObject({ userId: 25, messageId: message.id });

    const read = once(member, 'message:read');
    await emit(guide, 'message:read', { conversationId: message.conversationId });
    expect(await read).toMatchObject({ userId: 25, messageId: message.id });

    const typing = once(member, 'typing:start');
    await emit(guide, 'typing:start', { conversationId: message.conversationId });
    expect(await typing).toEqual({ conversationId: message.conversationId, userId: 25 });

    // Non-participant / not connected
    const denied = await emit(stranger, 'message:send', { toUserId: 12, text: 'hey' });
    expect(denied).toMatchObject({ ok: false, error: { code: 'CHAT_NOT_ALLOWED' } });
    const hidden = await emit(stranger, 'typing:start', { conversationId: message.conversationId });
    expect(hidden).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    const invalid = await emit(member, 'message:send', { toUserId: 25 });
    expect(invalid).toMatchObject({ ok: false, error: { code: 'VALIDATION_ERROR' } });
  });

  it('runs a full video call with signaling relay only between participants', async () => {
    const incoming = once(guide, 'call:incoming');
    const invite = await emit(member, 'call:invite', { toUserId: 25, type: 'video' });
    expect(invite.ok).toBe(true);
    const { callId } = invite.data;
    expect(invite.data.iceServers[0].urls).toContain('stun:stun.l.google.com:19302');
    expect(await incoming).toMatchObject({ callId, type: 'video', caller: { id: 12 } });

    const ringing = once(member, 'call:ringing');
    await emit(guide, 'call:ringing', { callId });
    expect(await ringing).toEqual({ callId });

    // Busy: a third party can't call someone in a call; stranger can't even reach them.
    expect((await emit(stranger, 'call:invite', { toUserId: 25, type: 'audio' })).error?.code).toBe(
      'CHAT_NOT_ALLOWED',
    );

    const accepted = once(member, 'call:accepted');
    expect((await emit(guide, 'call:accept', { callId })).ok).toBe(true);
    expect(await accepted).toEqual({ callId, type: 'video' });

    const offer = once(guide, 'webrtc:offer');
    await emit(member, 'webrtc:offer', { callId, sdp: { type: 'offer', sdp: 'v=0 fake' } });
    expect(await offer).toMatchObject({ callId, fromUserId: 12, sdp: { type: 'offer' } });

    const answer = once(member, 'webrtc:answer');
    await emit(guide, 'webrtc:answer', { callId, sdp: { type: 'answer', sdp: 'v=0 fake' } });
    expect(await answer).toMatchObject({ callId, fromUserId: 25 });

    const ice = once(guide, 'webrtc:ice-candidate');
    await emit(member, 'webrtc:ice-candidate', {
      callId,
      candidate: {
        candidate: 'candidate:1 1 udp 1 1.2.3.4 9 typ host',
        sdpMid: '0',
        sdpMLineIndex: 0,
      },
    });
    expect(await ice).toMatchObject({ callId });

    const spoof = await emit(stranger, 'webrtc:offer', {
      callId,
      sdp: { type: 'offer', sdp: 'x' },
    });
    expect(spoof).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });

    const ended = once(guide, 'call:ended');
    const summary = once(guide, 'message:new');
    expect((await emit(member, 'call:end', { callId })).data.status).toBe('completed');
    expect(await ended).toMatchObject({ callId, status: 'completed' });
    expect((await summary).message).toMatchObject({
      kind: 'call',
      meta: { callId, callStatus: 'completed' },
    });
    expect(store.state.callLogs.get(callId)).toMatchObject({
      status: 'completed',
      endReason: 'hangup',
    });
  });

  it('times out an unanswered call as missed and posts a missed-call message', async () => {
    const invite = await emit(member, 'call:invite', { toUserId: 25, type: 'audio' });
    const { callId } = invite.data;
    const timeout = once(member, 'call:timeout');
    const summary = once(guide, 'message:new');
    expect(await timeout).toMatchObject({ callId, status: 'missed', reason: 'timeout' });
    expect((await summary).message.body).toBe('Missed audio call');
    expect(store.state.callLogs.get(callId)?.status).toBe('missed');
  });

  it('handles reject and offline callee', async () => {
    const invite = await emit(member, 'call:invite', { toUserId: 25, type: 'video' });
    const rejected = once(member, 'call:rejected');
    await emit(guide, 'call:reject', { callId: invite.data.callId });
    expect(await rejected).toMatchObject({ status: 'rejected' });

    const offline = once(member, 'presence:offline');
    guide.disconnect();
    expect(await offline).toMatchObject({ userId: 25 });
    const res = await emit(member, 'call:invite', { toUserId: 25, type: 'video' });
    expect(res).toMatchObject({ ok: false, error: { code: 'USER_OFFLINE' } });
  });
});
