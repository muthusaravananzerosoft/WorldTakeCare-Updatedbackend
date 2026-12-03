# friends

Status: **implemented** (v1) — full guide for the web/mobile apps: [`documentation/friends.md`](../../friends.md).

## Purpose

Friend requests and symmetric friendships between any two active, non-admin users
(member ↔ member, member ↔ guide, guide ↔ guide). Independent of member↔guide
`connections`. A friendship opens chat, calls and presence exactly like an accepted
guide connection.

## Endpoints (`/api/v1/friends`, all Bearer-auth)

| Method | Path | Purpose |
|---|---|---|
| GET | `/` | My friends (`q`, `online`, `page`, `limit`) — owner only |
| GET | `/counts` | `{ friends, incomingRequests, outgoingRequests, unseenRequests }` |
| GET | `/status/:userId` | Relation to one user + `mutualFriends` |
| GET | `/mutual/:userId` | Mutual friends count |
| DELETE | `/:userId` | Unfriend (both sides, idempotent) |
| POST | `/requests` | Send `{ userId }` (auto-accepts a reverse pending request) |
| GET | `/requests/incoming` · `/requests/outgoing` | Pending lists |
| POST | `/requests/seen` | Clear the unseen badge |
| POST | `/requests/:userId/accept` · `/decline` | Recipient answers the request FROM `:userId` |
| DELETE | `/requests/:userId` | Sender cancels the request TO `:userId` |

## Rules

- No self requests (400); target must be active and non-admin (404); admins cannot send (403).
- Block either way → `403 FRIEND_REQUEST_NOT_ALLOWED` (neutral message).
- Already friends → `409 ALREADY_FRIENDS`; already pending from me → `409 FRIEND_REQUEST_EXISTS`.
- Pending from them → sending back auto-accepts (200, `autoAccepted: true`).
- After a decline the same sender waits 24h → `429 FRIEND_REQUEST_COOLDOWN` (`details.retryAt`).
- Only the recipient accepts/declines, only the sender cancels; anyone else gets 404.
- Accept is one transaction (request → accepted + friendship insert).
- `POST /chat/blocks` removes the friendship and cancels pending requests both ways.

## Tables

`friendships(user_low < user_high)`, `friend_requests` (one pending per pair via generated
`pending_key`), `legacy_friends_import` (ETL log) — `database/migrations/2026-12-02b_friends.sql`.

## Legacy behaviour replaced

- `add-friend.php` / `accept-friend.php` / `friends.php` / `friends-requests.php` /
  `view/get-friends-request.php` / `view/get-online-friends.php`.
- Data: `friend_request` (pending) + `user.friends` CSV → copied by `npm run friends:migrate-legacy`
  (legacy table and column are never modified).

## Fixed legacy bugs

B-15 CSV friendships / duplicates → one row per pair · B-16 one-sided unfriend → both-sided ·
B-05 state changes via GET → POST/DELETE only · B-03 SQL injection → parameterised queries.
