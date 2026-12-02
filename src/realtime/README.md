# Realtime layer (Socket.io)

Implemented. Socket.io attaches to the HTTP server created in `src/server.ts` (same port, path
`/socket.io`) and authenticates the handshake with the same JWT verifier as REST.

```
realtime/
  socket-server.ts        # createSocketServer(): CORS, JWT handshake, user rooms, presence, handler wiring
  gateway.ts              # realtimeGateway: emit to user:<id> rooms / sockets from services + REST controllers
  events.ts               # event-name contract shared with web + mobile
  socket-utils.ts         # bindEvent(): auth + rate limit + Zod validation + { ok, data | error } ack
  socket-rate-limiter.ts  # per-socket fixed-window limits
  handlers/               # chat, calls (WebRTC signaling), presence
```

Full event and endpoint reference: `documentation/chat-and-calls.md`.

Scaling: presence and call state are in memory (single instance). To run several instances, add
`@socket.io/redis-adapter` in `socket-server.ts` and move those maps to Redis.
