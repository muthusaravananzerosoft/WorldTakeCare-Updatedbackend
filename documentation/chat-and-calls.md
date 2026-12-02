# Chat, messages and calls (Socket.io + WebRTC)

Real-time 1:1 chat, delivered/read receipts, typing, presence and audio/video call
signaling for the web app (Next.js) and future mobile apps.

- **Who can talk:** two active members with an **accepted connection** (`connections`, either
  direction) and **no block** either way (`user_blocks`). Checked on every send, typing event and call.
- **Transport:** Socket.io on the same host/port as the API, path `/socket.io`.
- **Calls:** WebRTC peer-to-peer. The server only rings, tracks state and relays SDP/ICE between the
  two devices of an active `callId`. Media never passes through the API.
- REST is the source for history and inboxes. Every write made over REST is pushed over sockets too.

## 1. Setup

1. Run the migration `database/migrations/2026-12-02a_chat_and_calls.sql` (phpMyAdmin → SQL, or
   `mysql -u <user> -p <db> < database/migrations/2026-12-02a_chat_and_calls.sql`). It is safe to re-run.
2. Optional `.env` keys (defaults shown in `.env.example`): `CHAT_MESSAGE_MAX_LENGTH`,
   `CALL_RING_TIMEOUT_SEC`, `STUN_URLS`, `TURN_URLS`, `TURN_USERNAME`, `TURN_CREDENTIAL`.
3. Frontend: `npm i socket.io-client`.

```ts
import { io } from 'socket.io-client';

const socket = io(process.env.NEXT_PUBLIC_API_ORIGIN!, {  // e.g. https://api.example.com (no /api/v1)
  path: '/socket.io',
  auth: { token: accessToken },                          // same JWT as REST
  transports: ['websocket'],
});
socket.on('connect_error', (err) => { /* err.message starts with UNAUTHORIZED → re-login */ });
socket.on('session:ready', ({ userId }) => { /* connected + authenticated */ });
```

Native clients can send `Authorization: Bearer <token>` as a handshake header instead of `auth.token`.

## 2. Ack format (every client → server event)

Pass a callback as the last argument:

```ts
socket.emit('message:send', payload, (res) => {
  // { ok: true, data } | { ok: false, error: { code, message, details? } }
});
```

Error codes: `UNAUTHORIZED`, `VALIDATION_ERROR`, `TOO_MANY_REQUESTS`, `NOT_FOUND`, `FORBIDDEN`,
`CONFLICT`, `CHAT_NOT_ALLOWED` (not connected/blocked), `USER_BUSY`, `USER_OFFLINE`, `INTERNAL_ERROR`.

Per-socket rate limits: messages 20 per 10 s, receipts 120 per 10 s, typing 40 per 10 s, call invites 6 per minute,
call controls 30 per minute, WebRTC signals 300 per 10 s, presence queries 30 per 10 s.

## 3. REST endpoints (`/api/v1`, all need `Authorization: Bearer`)

| Method | Path | Purpose |
|---|---|---|
| GET | `/chat/conversations?page=&limit=` (also `GET /chat`) | Inbox: `otherUser`, `lastMessage`, `unreadCount`, `canMessage`, other side's read/delivered ids |
| POST | `/chat/conversations` `{ userId }` | Get or create the 1:1 conversation (403 `CHAT_NOT_ALLOWED` if not connected/blocked) |
| GET | `/chat/conversations/:id/messages?before=&limit=` | History, oldest→newest. Pass `nextCursor` as `before` for older messages |
| GET | `/chat/conversations/:id/messages?after=<lastId>` | Catch up after a reconnect |
| POST | `/chat/conversations/:id/messages` `{ text, clientMsgId? }` | Send fallback (sockets preferred) |
| POST | `/chat/conversations/:id/read` `{ messageId? }` | Mark read up to a message id (default: latest) |
| DELETE | `/chat/messages/:id` | Delete for me (the other side still sees it) |
| GET | `/chat/unread-count` | `{ unreadTotal }` for the header badge |
| GET / POST / DELETE | `/chat/blocks`, `/chat/blocks` `{ userId }`, `/chat/blocks/:userId` | List / block / unblock |
| GET | `/calls/ice-servers` | `{ iceServers }` → `new RTCPeerConnection({ iceServers })` |
| GET | `/calls/history?before=&limit=` (also `GET /calls`) | Calls with `direction`, `status`, `durationSec`, `otherUser`, `nextCursor` |
| GET | `/presence?userIds=1,2` | `{ statuses: [{ userId, online, lastSeenAt }] }`. Only users you are connected with |

Message object:

```json
{ "id": 41, "conversationId": 7, "senderId": 12, "kind": "text", "body": "Hi!",
  "meta": null, "clientMsgId": "tmp-123", "createdAt": "2026-12-02T10:00:00.000Z", "status": "read" }
```

`kind: "call"` messages carry `meta: { callId, callType, callStatus, durationSec }`, with bodies such as
"Missed video call", "Declined audio call" or "Video call (2:05)". `status` (`sent|delivered|read`)
is only set on your own messages. **Render `body` as plain text, never as HTML.**

## 4. Socket events: chat

| Direction | Event | Payload | Ack `data` / notes |
|---|---|---|---|
| C→S | `message:send` | `{ conversationId \| toUserId, text, clientMsgId? }` | `{ clientMsgId, message }`. Retrying with the same `clientMsgId` returns the same message (no duplicate) |
| S→C | `message:new` | `{ message }` | Goes to the recipient and to the sender's other devices |
| C→S | `message:delivered` | `{ conversationId, messageId }` | Emit when a message arrives on the device |
| S→C | `message:delivered` | `{ conversationId, userId, otherUserId, messageId, at }` | To the sender: everything ≤ `messageId` is delivered |
| C→S | `message:read` | `{ conversationId, messageId? }` | Emit when the chat is open/visible |
| S→C | `message:read` | same shape as delivered | To the sender and the reader's other devices |
| C→S / S→C | `typing:start`, `typing:stop` | `{ conversationId }` → `{ conversationId, userId }` | Throttle on the client (e.g. 1 per 3 s) and auto-stop after about 5 s |
| S→C | `message:deleted` | `{ messageId, conversationId }` | Delete-for-me sync to your own devices |

## 5. Socket events: presence

| Direction | Event | Payload |
|---|---|---|
| S→C | `presence:online` | `{ userId }`. Sent to that user's connections when their first device connects |
| S→C | `presence:offline` | `{ userId, lastSeenAt }`. Sent when their last device disconnects |
| C→S | `presence:query` | `{ userIds: number[] }` → ack `{ statuses }` |

## 6. Socket events: calls (video, or audio = same flow with camera off)

| Direction | Event | Payload | Notes |
|---|---|---|---|
| C→S | `call:invite` | `{ toUserId, type: 'video' \| 'audio' }` | Ack `{ callId, conversationId, type, caller, callee, ringTimeoutSec, iceServers }`. Errors: `USER_OFFLINE` (logged as missed), `USER_BUSY`, `CHAT_NOT_ALLOWED` |
| S→C | `call:incoming` | `{ callId, conversationId, type, caller, callee }` | Rings every device of the callee |
| S→C | `call:outgoing` | same | To the caller's other devices |
| C→S | `call:ringing` | `{ callId }` | Callee device is ringing → caller gets `call:ringing { callId }` |
| C→S | `call:accept` | `{ callId }` | Binds the accepting device. Caller gets `call:accepted { callId, type }`. Callee's other devices get `call:answered-elsewhere` |
| C→S | `call:reject` | `{ callId }` | Caller gets `call:rejected` |
| C→S | `call:cancel` | `{ callId }` | Caller hangs up while ringing. Callee gets `call:cancelled` |
| C→S | `call:busy` | `{ callId }` | Callee is busy. Caller gets `call:busy` |
| C→S | `call:end` | `{ callId }` | Hang up (while ringing this acts as cancel/reject). Other side gets `call:hangup` |
| S→C | `call:timeout` | `{ callId, ... }` | No answer after `CALL_RING_TIMEOUT_SEC` (40 s), logged as missed |
| S→C | `call:ended` | `{ callId, conversationId, status, reason, durationSec }` | **Always** sent to both users at the end. Close the UI and the peer connection |
| C→S / S→C | `webrtc:offer`, `webrtc:answer` | `{ callId, sdp: RTCSessionDescriptionInit }` | Relayed only between the caller device and the accepting device, after accept |
| C→S / S→C | `webrtc:ice-candidate` | `{ callId, candidate: RTCIceCandidateInit \| null }` | Same rule. Received payloads add `fromUserId` |

End statuses: `completed`, `missed`, `rejected`, `cancelled`, `busy`, `failed`. If the caller's device
or the bound callee device disconnects, the call ends (`reason: 'disconnected'`).

### Call flow

```
Caller                      API (Socket.io)                     Callee
call:invite ───────────────▶ log 'ringing', start 40 s timer ─▶ call:incoming
                            ◀─────────────────────────────────  call:ringing
call:ringing ◀───────────────
                            ◀─────────────────────────────────  call:accept  (getUserMedia first)
call:accepted ◀─────────────  log 'ongoing'
createOffer → webrtc:offer ─▶ relay ───────────────────────────▶ setRemoteDescription, createAnswer
setRemoteDescription ◀────── relay ◀──────────────────────────── webrtc:answer
webrtc:ice-candidate ⇄ relay ⇄ webrtc:ice-candidate  → media flows peer-to-peer
call:end ──────────────────▶ log 'completed' + duration, post "Video call (m:ss)" message
call:ended ◀──────────────── ───────────────────────────────────▶ call:ended
```

Client tips: get `iceServers` from the invite/accept ack (or `GET /calls/ice-servers`), request
camera/mic only when a call starts, use `{ video: false }` for audio calls, and keep the ring screen
open until `call:ended`/`call:timeout`.

## 7. TURN (for users on strict networks)

STUN (Google, free) works for most users. About 15–20% need a TURN relay:

- **Now (free tier):** create a Metered.ca TURN app and set `TURN_URLS`, `TURN_USERNAME` and `TURN_CREDENTIAL`.
- **Later:** self-host coturn on a VPS and point the same three variables at it. No code changes are needed.

The credentials are returned to logged-in users only (that is how WebRTC works). Use credentials that
are limited to this app.

## 8. Scaling note

Presence and live call state live in process memory. That is correct for one API instance. To run more
than one, add `@socket.io/redis-adapter` in `src/realtime/socket-server.ts` and move the presence and
call maps to Redis.

## 9. Code map

| Layer | Files |
|---|---|
| Socket server + auth | `src/realtime/socket-server.ts`, `gateway.ts`, `events.ts`, `socket-utils.ts`, `socket-rate-limiter.ts` |
| Socket handlers | `src/realtime/handlers/chat.handlers.ts`, `call.handlers.ts`, `presence.handlers.ts` |
| Services | `src/services/chat.service.ts`, `call.service.ts`, `presence.service.ts`, `relationship.service.ts` |
| Repositories | `src/repositories/chat.repository.ts`, `call-log.repository.ts`, `presence.repository.ts`, `relationship.repository.ts` |
| REST | `src/routes/chat.routes.ts`, `call.routes.ts`, `presence.routes.ts` + controllers, `src/validators/chat|call|presence.validation.ts` |
| Tests | `tests/chat-service.test.ts`, `tests/realtime-socket.test.ts`, `tests/ice-servers.test.ts` |
