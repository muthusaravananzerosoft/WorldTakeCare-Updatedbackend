# guide-bookings (implemented)

Member → guide booking requests.

## Endpoints

| Method | Path | Auth | Description |
| ------ | ---- | ---- | ----------- |
| GET | `/api/v1/guide-bookings` | member/guide | My bookings (`status`, `type=sent\|received\|all`, pagination) |
| POST | `/api/v1/guide-bookings` | member | Send a booking request to a published guide |
| GET | `/api/v1/guide-bookings/:id` | parties | Booking detail |
| PATCH | `/api/v1/guide-bookings/:id/accept` | addressed guide | Accept a pending request |
| PATCH | `/api/v1/guide-bookings/:id/decline` | addressed guide | Decline a pending request |
| PATCH | `/api/v1/guide-bookings/:id/cancel` | requesting member | Cancel a pending or accepted booking |

## Rules

- Only `member` accounts can create requests; the target must be a published, active guide profile.
- Required booking input: `guideId`, `startDate`, `endDate` (`YYYY-MM-DD`, end not before start). Optional: `travelers` (default 1, capped by the guide's maximum group size and never above 50), `meetingPoint`, `message`.
- One active (`pending`/`accepted`) overlapping date-range request per member/guide pair; overlaps return `409`.
- The addressed guide is the implicit recipient. Only that guide can accept/decline; only the requesting member can cancel.
- Unrelated users receive `404` rather than confirmation that a booking exists.

## Table

`guide_bookings` — see `database/migrations/2026-12-03a_guide_bookings.sql`.
