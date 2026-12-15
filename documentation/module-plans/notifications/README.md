# notifications (implemented)

In-app bell feed. Rows live in `notifications` (`database/migrations/2026-12-15a_notifications.sql`).
Socket.io `notification:new` is the live push; REST is the source of history.

## Endpoints (`/api/v1/notifications`, Bearer required)

| Method | Path | Purpose |
|---|---|---|
| GET | `/` `?page=&limit=&after=` | Feed (newest first). `after` returns newer ids for polling. |
| GET | `/unread-count` | `{ unreadCount }` for the header badge |
| POST | `/:id/read` | Mark one notice read |
| POST | `/read-all` | Mark every notice read |

## Who writes rows

| Event | Recipient | `kind` |
|---|---|---|
| Friend request sent | The other member | `friend_request` |
| Friend request accepted | The original sender | `friend_accepted` |
| Friend request declined | The original sender | `friend_declined` |
| New chat message | The other participant | `message` |

A second unread row for the same `(user, kind, entity)` updates the existing row instead of stacking.

## Must NOT reproduce

B-24 the birthday cron POSTs every birthday member's email and name to a third-party domain
(`zerosofttech.com`) and creates a new empty file in the web root on each run.
Mobile push and email-for-every-message are out of scope.
