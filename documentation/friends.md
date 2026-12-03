# Friends API — guide for the web and mobile apps

Base path: `/api/v1/friends`. Every route needs `Authorization: Bearer <accessToken>`
(use `authedRequest` from `lib/trips.ts` on the web). Responses use the normal envelope
`{ success, data, meta }` and errors `{ success: false, error: { code, message, details? } }`.

Members **and** guides can be friends with each other. Admin accounts cannot.
Friend lists are private: you only ever see **your own** list.

## Shapes

```ts
type FriendUser = {
  id: number;
  firstName: string;
  lastName: string;
  username: string | null;
  role: 'member' | 'guide';
  profileImage: string | null;          // absolute URL or null
  country: { id: number; code: string | null; name: string } | null;
  city: string | null;
};

type FriendListItem = FriendUser & { online: boolean; friendsSince: string /* ISO */ };

type FriendRequestItem = {
  id: number;
  user: FriendUser;                      // requester (incoming) / recipient (outgoing)
  createdAt: string;
  seen: boolean;
};

type FriendStatus =
  | 'none' | 'friends' | 'request_sent' | 'request_received'
  | 'blocked'      // I blocked them
  | 'unavailable'  // they blocked me (shown neutrally — hide the button)
  | 'self';

type FriendCounts = { friends: number; incomingRequests: number; outgoingRequests: number; unseenRequests: number };
```

Paged lists return `{ <items>, page, limit, total, totalPages }` (`limit` 1–100, default 20).

## Endpoints

| Method | Path | Body / query | `data` |
|---|---|---|---|
| GET | `/friends` | `?q=&online=true\|false&page=&limit=` | `{ friends: FriendListItem[], page, limit, total, totalPages }` |
| GET | `/friends/counts` | — | `FriendCounts` |
| GET | `/friends/status/:userId` | — | `{ userId, status: FriendStatus, requestId, friendsSince, mutualFriends }` |
| GET | `/friends/mutual/:userId` | — | `{ userId, mutualFriends }` |
| DELETE | `/friends/:userId` | — | `{ status: 'none', removed: boolean }` |
| POST | `/friends/requests` | `{ userId: number }` | 201 `{ status: 'request_sent', autoAccepted: false, request: FriendRequestItem, friend: null }` or 200 `{ status: 'friends', autoAccepted: true, request: null, friend: FriendListItem }` |
| GET | `/friends/requests/incoming` | `?page=&limit=` | `{ requests: FriendRequestItem[], … }` |
| GET | `/friends/requests/outgoing` | `?page=&limit=` | `{ requests: FriendRequestItem[], … }` |
| POST | `/friends/requests/seen` | — | `{ updated: number }` |
| POST | `/friends/requests/:userId/accept` | — (`:userId` = who sent it) | `{ status: 'friends', friend: FriendListItem }` |
| POST | `/friends/requests/:userId/decline` | — | `{ status: 'none', requestId }` |
| DELETE | `/friends/requests/:userId` | — (`:userId` = who I sent it to) | `{ status: 'none', requestId }` |

Accept/decline/cancel all use the **other user's id**, so the profile button never needs a request id.

### Errors to handle

| HTTP | `error.code` | When | Suggested UI |
|---|---|---|---|
| 400 | `BAD_REQUEST` / `VALIDATION_ERROR` | self request, bad id | — |
| 403 | `FRIEND_REQUEST_NOT_ALLOWED` | block either way / admin account | "You can't send a request to this member" |
| 404 | `NOT_FOUND` | user missing/inactive, or no pending request | refresh status |
| 409 | `ALREADY_FRIENDS` / `FRIEND_REQUEST_EXISTS` | duplicate | refresh status |
| 429 | `FRIEND_REQUEST_COOLDOWN` | re-send within 24h after a decline (`details.retryAt`) | "Try again later" |
| 429 | `TOO_MANY_REQUESTS` | rate limit (20 sends/min, 30 other writes/min) | — |

## Cards that already carry the status

- `GET /discovery/members` → every member card has `friendStatus: 'none' | 'friends' | 'request_sent' | 'request_received'`.
- `GET /users/:id` (public member profile) → `member.friendStatus` (same values).
- Both are `'none'` for guests. For blocked / self use `GET /friends/status/:userId`.

## Realtime (Socket.io, server → client only)

Connect exactly like chat (`documentation/chat-and-calls.md`). Events go to every open
device of the user (also the device that made the change), so just listen and update state.

| Event | Sent to | Payload |
|---|---|---|
| `friend:request` | recipient | `{ request: FriendRequestItem }` (user = the sender) |
| `friend:accepted` | both users | `{ requestId, friend: FriendListItem }` (friend = the other user) |
| `friend:declined` | both users | `{ requestId, userId }` (userId = the other user) |
| `friend:cancelled` | both users | `{ requestId, userId }` |
| `friend:removed` | both users (blocker only on block) | `{ userId }` |
| `friend:counts` | each affected user | `FriendCounts` |

Chat, calls and presence now work between friends (no guide connection needed). When a
friendship ends, the chat history stays, but new messages/calls are refused with
`403 CHAT_NOT_ALLOWED` unless there is still a guide connection.

## Frontend wiring notes (Jeril)

1. `lib/friends.ts` — wrappers like `lib/favorites.ts` over `authedRequest`.
2. Header: change the "Friends" nav item to `/friends/`; badge = `unseenRequests` from
   `GET /friends/counts`, then keep it fresh with `friend:counts`. Opening the requests
   tab → `POST /friends/requests/seen`.
3. New `/friends` page (tabs: Friends · Requests received · Requests sent) using the three list endpoints.
4. `FriendButton` (like `FavoriteButton`) on `member-public-profile.tsx`, `meet-people.tsx` cards
   and guide profiles. Start from `friendStatus` on the card (or `GET /friends/status/:id`):
   - `none` → "Add friend" → `POST /friends/requests { userId }`
   - `request_sent` → "Requested" (menu: Cancel → `DELETE /friends/requests/:id`)
   - `request_received` → "Accept" / "Decline"
   - `friends` → "Friends ✓" (menu: Unfriend → `DELETE /friends/:id`, Block → `POST /chat/blocks`)
   - `blocked` → "Unblock" (`DELETE /chat/blocks/:id`); `unavailable`/`self` → hide.
5. "Chat" / video buttons can be enabled when `friendStatus === 'friends'`.
6. Trip visibility `"friends"` will be enforced once the trips module reads `friendships`.

## Database + legacy data

1. Run `database/migrations/2026-12-02b_friends.sql` (after `2026-12-02a_chat_and_calls.sql`,
   which creates `user_blocks`).
2. Copy legacy data (reads `user.friends` + `friend_request`, never changes them):
   ```bash
   npm run friends:migrate-legacy -- --dry-run   # prints counts only
   npm run friends:migrate-legacy                # writes
   # on the server after `npm run build`:
   node dist/scripts/migrate-legacy-friends.js --dry-run
   node dist/scripts/migrate-legacy-friends.js
   ```
   Uses `DATABASE_URL` from `.env`. Rules: drops ids of missing / soft-deleted users and self
   ids, one row per pair (one-sided CSV entries become mutual), newest pending request per
   direction, skips requests where the pair are already friends, and requests in both
   directions become a friendship. Every imported pair is logged in `legacy_friends_import`, so
   re-running is safe and never re-adds a friendship someone has since removed.
