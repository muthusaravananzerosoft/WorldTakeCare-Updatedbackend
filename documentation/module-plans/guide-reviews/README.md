# guide-reviews (implemented)

Booking-qualified member reviews for guides.

## Endpoints

| Method | Path | Auth | Description |
| ------ | ---- | ---- | ----------- |
| GET | `/api/v1/guide-reviews?guideId=:id` | public | Published reviews for one guide, newest first (`page`, `limit` max 50) |
| POST | `/api/v1/guide-reviews` | member | Create a review for an accepted booking |
| PATCH | `/api/v1/guide-reviews/:id` | review author | Update rating and/or comment (`comment: null` clears it) |
| DELETE | `/api/v1/guide-reviews/:id` | review author | Delete the author's review |

## Rules

- Only `member` accounts can create reviews.
- Create input is `bookingId`, `rating` (integer 1–5), and optional `comment`.
- The booking must belong to the requester, be `accepted`, and its `endDate` must have arrived.
- `memberId` and `guideId` are derived from the booking server-side — request bodies cannot spoof them.
- One published review per member/guide pair and one review per booking. Duplicates return `409`.
- Public lists expose only `published` reviews; unrelated users never receive write access to another author's review.
- Hidden reviews are reserved for future moderation tooling and are not public or author-editable.
- Guide directory/detail `rating` is the average published rating rounded to one decimal, and `reviewCount` is the published-review count.

## Table

`guide_reviews` — see `database/migrations/2026-12-03b_guide_reviews.sql`.
Apply `2026-12-03a_guide_bookings.sql` first because reviews reference `guide_bookings`.
