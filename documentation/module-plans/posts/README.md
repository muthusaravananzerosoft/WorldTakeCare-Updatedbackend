# Posts — travel posts + comments

Status: **implemented** (v2 — 2026-12-03). Full API contract for the web/mobile
apps: [`documentation/posts.md`](../../posts.md).

## Purpose

The travel feed. Members publish **stories** (title, long text, published
date, reading time) and short **statuses** (text only, optional title), each
with one optional uploaded image and a visibility (`public` / `friends` /
`private`). Others like, comment (one level of replies), save and report.

## Endpoints (all under `/api/v1/posts`)

| Method | Path                                   | Auth        | Description                                  |
| ------ | -------------------------------------- | ----------- | -------------------------------------------- |
| GET    | `/?page&limit&userId&type&feed`        | optional    | Feed (visibility-filtered)                   |
| POST   | `/`                                    | required    | Create (JSON or multipart `post` + `image`)  |
| GET    | `/saved`                               | required    | My saved posts                               |
| GET    | `/reports?status`                      | admin       | Report queue                                 |
| PATCH  | `/reports/:reportId`                   | admin       | Set report status                            |
| GET    | `/:id`                                 | optional    | Post detail                                  |
| PATCH  | `/:id`                                 | owner/admin | Update (type immutable; `imageUrl: null`)    |
| DELETE | `/:id`                                 | owner/admin | Delete (+ uploaded image file)               |
| POST   | `/:id/image`                           | owner/admin | Upload/replace image (multipart `image`)     |
| DELETE | `/:id/image`                           | owner/admin | Remove image                                 |
| PUT/DELETE | `/:id/like`                        | required    | Like / unlike → `{ isLiked, likeCount }`     |
| PUT/DELETE | `/:id/save`                        | required    | Save / un-save → `{ isSaved }`               |
| POST   | `/:id/report`                          | required    | Report (409 `ALREADY_REPORTED` on repeat)    |
| GET    | `/:id/comments?sort`                   | optional    | Top-level comments + first 3 replies         |
| POST   | `/:id/comments`                        | required    | Comment (`parentId` = reply)                 |
| GET    | `/:id/comments/:cid/replies`           | optional    | Paged replies                                |
| POST   | `/:id/comments/:cid/replies`           | required    | Reply                                        |
| PATCH  | `/:id/comments/:cid`                   | owner/admin | Edit comment                                 |
| DELETE | `/:id/comments/:cid`                   | owner/admin | Delete comment (soft if it has replies)      |
| PUT/DELETE | `/:id/comments/:cid/like`          | required    | Like / unlike a comment                      |

## Rules

- User id always comes from the token — never the body.
- Visibility is enforced in SQL (`visibleTo()` in `post.repository.ts`):
  guests → public posts of active authors; members → public + friends'
  `friends` posts + their own; a block in either direction hides
  everything; admins see all (moderation). Anything not visible → **404**.
- Likes, saves, comments and reports need the post to be visible to you.
- Non-owner edits/deletes → **404**; admins bypass the owner check.
- Replies are one level deep; a reply to a reply attaches to the top-level
  comment. Deleting a top-level comment that has replies soft-deletes it.
- Images: file upload only (JPG/PNG/GIF/WebP ≤ 5 MB, checked by content
  signature) via the local `MediaStorage`; external `imageUrl` strings are
  rejected on writes; old uploaded files are deleted on replace/remove.
- Rate limits: writes 30/min, likes/saves 20/min, reports 5 per 10 min.
- Realtime (no email): `post:commented`, `post:comment_replied`,
  `post:liked`, `post:comment_liked`, `post:counts`.

## Tables

- `posts` (+ `type`, `visibility`, `source`; `title` nullable)
- `post_comments` (+ `parent_comment_id`, `deleted_at`, `source`)
- `post_likes`, `comment_likes`, `post_saves`, `post_reports`
- `legacy_posts_import` — ETL log

Migrations: `2026-11-19d_posts.sql`, `2026-12-03a_posts_v2.sql`.
Legacy ETL: `npm run posts:migrate-legacy -- --dry-run` (see posts.md).
