# Posts & comments API (v2)

Audience: web (Jeril) and mobile developers. Base URL: `/api/v1/posts`.
All responses use the standard envelope `{ success, data, meta }`; errors are
`{ success: false, error: { code, message, details? } }` — branch on `code`.

> **TL;DR of what changed for the current web app**
>
> 1. Sending `imageUrl` as a string is now **rejected** (400 `VALIDATION_ERROR`).
>    Upload the file instead (see [Images](#images)). `imageUrl: null` still removes it.
> 2. Send the Bearer token on **reads** too (`GET /posts`, `/posts/:id`,
>    `/posts/:id/comments`) — otherwise you only get public posts and
>    `isLiked`/`isSaved` are always `false`. Switch `lib/posts.ts` reads from
>    `apiRequest` to `authedRequest` (or attach the token when present).
> 3. `title` can be `null` (status posts) — render the description instead.
> 4. Posts and comments gained fields (all additive). Old fields are unchanged.

## Post types & visibility

| type     | title                 | description | publishedDate        |
| -------- | --------------------- | ----------- | -------------------- |
| `story`  | required, ≤ 300       | ≤ 20 000    | required `YYYY-MM-DD`|
| `status` | optional / `null`     | ≤ 5 000     | optional, default today |

`type` defaults to `story` (so the current create form keeps working) and
cannot be changed after creation. Existing posts are all `story`.

`visibility`: `public` (default) | `friends` | `private`.

| Viewer                | Sees                                                          |
| --------------------- | ------------------------------------------------------------- |
| Guest (no token)      | `public` posts                                                |
| Signed-in member      | `public` + `friends` posts of **friends** + **all own** posts |
| Admin                 | everything (moderation)                                       |

A block in either direction hides the other person's posts and comments, and
likes/comments/saves/reports on them answer a neutral **404**. Posts of
suspended/deleted/inactive accounts are hidden from everyone but the author.
You can only like, comment, save or report a post you can see.

## Shapes

```ts
type PostAuthor = {
  id: number; firstName: string | null; lastName: string | null;
  username: string | null; role: 'member' | 'guide' | 'admin';
  profileImage: string | null;   // guide photo when the guide profile is published
};

type Post = {
  id: number;
  type: 'story' | 'status';
  visibility: 'public' | 'friends' | 'private';
  title: string | null;
  description: string;
  imageUrl: string | null;
  readingTimeMin: number;        // auto, ~200 words/min
  publishedDate: string;         // YYYY-MM-DD
  createdAt: string; updatedAt: string;   // ISO
  author: PostAuthor;
  commentCount: number;          // excludes soft-deleted comments
  likeCount: number;
  isLiked: boolean;              // false for guests
  isSaved: boolean;              // false for guests
  isOwner: boolean;              // viewer is the author (admins: use role for canManage)
};

type Comment = {
  id: number; postId: number;
  parentId: number | null;       // null = top-level
  comment: string;               // "This comment was deleted." when isDeleted
  isDeleted: boolean;
  createdAt: string; updatedAt: string;
  author: PostAuthor | null;     // null when isDeleted
  likeCount: number; isLiked: boolean;
  replyCount: number;
  replies?: Comment[];           // first 3 replies — top-level items of the comments list only
};

type Paged<K extends string, T> = { [k in K]: T[] } & { page: number; limit: number; total: number; totalPages: number };
```

## Endpoints

`page` ≥ 1 (default 1), `limit` 1–50 (default 10) on every list.
"optional" auth = works without a token, personalised with one.

### Posts

| Method | Path | Auth | Params / body | `data` |
| --- | --- | --- | --- | --- |
| GET | `/posts` | optional | `page, limit, userId?, type?=story\|status, feed?=all\|friends` | `Paged<'posts', Post>` |
| POST | `/posts` | required | JSON `{ type?, visibility?, title?, description, publishedDate? }` **or** multipart (`post` = that JSON as a string, `image` = file) | `Post` (201) |
| GET | `/posts/:id` | optional | — | `Post` |
| PATCH | `/posts/:id` | owner/admin | `{ title?, description?, publishedDate?, visibility?, imageUrl?: null }` | `Post` |
| DELETE | `/posts/:id` | owner/admin | — | `{ deleted: true }` |
| POST | `/posts/:id/image` | owner/admin | multipart `image` | `Post` |
| DELETE | `/posts/:id/image` | owner/admin | — | `Post` |
| PUT | `/posts/:id/like` | required | — | `{ isLiked: true, likeCount }` |
| DELETE | `/posts/:id/like` | required | — | `{ isLiked: false, likeCount }` |
| PUT | `/posts/:id/save` | required | — | `{ isSaved: true }` |
| DELETE | `/posts/:id/save` | required | — | `{ isSaved: false }` |
| GET | `/posts/saved` | required | `page, limit` | `Paged<'posts', Post>` (most recently saved first) |
| POST | `/posts/:id/report` | required | `{ reason, note? (≤500) }` | `{ id, postId, reason, note, status: 'open' }` (201) |

- `?userId=X` — that author's posts. When X is you, you get **all** your posts
  (private included) — use this for the profile **Posts** tab.
- `?feed=friends` — only posts by your friends (401 without a token).
- `reason` ∈ `spam, harassment, hate, nudity, violence, scam, misinformation, other`.
  One report per user per post → second one is **409 `ALREADY_REPORTED`**;
  reporting your own post is 400.
- Like/save calls are idempotent: repeating `PUT` or `DELETE` is safe, so the
  heart button can simply send `PUT` when `isLiked === false` else `DELETE`
  and render the returned values.

### Comments

| Method | Path | Auth | Params / body | `data` |
| --- | --- | --- | --- | --- |
| GET | `/posts/:id/comments` | optional | `page, limit, sort?=oldest\|newest` (default oldest) | `Paged<'comments', Comment>` — top-level only, each with `replyCount` + first 3 `replies` |
| POST | `/posts/:id/comments` | required | `{ comment (1–2000), parentId? }` | `Comment` (201) |
| GET | `/posts/:id/comments/:commentId/replies` | optional | `page, limit` (oldest first) | `Paged<'replies', Comment>` |
| POST | `/posts/:id/comments/:commentId/replies` | required | `{ comment }` | `Comment` (201) |
| PATCH | `/posts/:id/comments/:commentId` | author/admin | `{ comment }` | `Comment` |
| DELETE | `/posts/:id/comments/:commentId` | author/admin | — | `{ deleted: true }` |
| PUT | `/posts/:id/comments/:commentId/like` | required | — | `{ isLiked: true, likeCount }` |
| DELETE | `/posts/:id/comments/:commentId/like` | required | — | `{ isLiked: false, likeCount }` |

Rules:

- **One level of replies.** Replying to a reply attaches the new comment to the
  top-level comment (`parentId` = top-level id). Show "View N more replies"
  when `replyCount > replies.length` and load the rest from `/replies`.
- **Delete rule.** A top-level comment that still has replies is
  *soft-deleted*: it stays in the list as `isDeleted: true`, text
  `"This comment was deleted."`, `author: null`, and its replies remain.
  Without replies it is removed. When the last reply under a soft-deleted
  comment is deleted, the placeholder disappears too. Replies are always
  removed outright. Soft-deleted comments cannot be replied to, edited or liked.
- Comments by people you blocked (or who blocked you) are hidden from you.

### Admin — reports

| Method | Path | Body / params | `data` |
| --- | --- | --- | --- |
| GET | `/posts/reports` | `page, limit (≤100, default 20), status?=open\|reviewed\|dismissed\|actioned` | `Paged<'reports', Report>` newest first |
| PATCH | `/posts/reports/:reportId` | `{ status }` | `Report` (sets `reviewedBy`, `reviewedAt`) |

`Report = { id, postId, reporterId, reason, note, status, reviewedBy, reviewedAt, createdAt, reporter: { id, firstName, lastName }, post: { id, userId, title, excerpt } }`.
To act on a report, delete the post with `DELETE /posts/:id` as admin and mark the report `actioned`.

## Images

File upload only — JPG, PNG, GIF or WebP, max **5 MB**, verified by file
content (not by extension). Stored with the same media storage as profile
photos (`/uploads/post-images/{postId}/...`).

- **Create with image** (one request):
  ```js
  const fd = new FormData();
  fd.append('post', JSON.stringify({ type: 'story', title, description, publishedDate, visibility }));
  fd.append('image', file);
  await authedRequest('/posts', { method: 'POST', body: fd }); // don't set Content-Type yourself
  ```
- **Add/replace later**: `POST /posts/:id/image` with multipart field `image`.
  The previous uploaded file is deleted.
- **Remove**: `DELETE /posts/:id/image` or `PATCH /posts/:id` `{ "imageUrl": null }`.
- Errors: 413 `PAYLOAD_TOO_LARGE` (> 5 MB), 415 `UNSUPPORTED_FILE_TYPE`.
- Old posts that hold an external URL keep displaying it; it is just not
  accepted on new writes.

Current `components/posts.tsx` has a URL text box for the image — replace it
with a file input and either send multipart on create or call
`/posts/:id/image` right after creating.

## Realtime (Socket.io)

Same connection/auth as chat (see `chat-and-calls.md`); events arrive in the
user's own room. No emails are sent.

| Event | To | Payload |
| --- | --- | --- |
| `post:commented` | post author (not for own comments) | `{ postId, comment: Comment }` |
| `post:comment_replied` | author of the comment replied to | `{ postId, parentId, inReplyTo, comment: Comment }` |
| `post:liked` | post author (new likes only, not self) | `{ postId, user: PostAuthor, likeCount }` |
| `post:comment_liked` | comment author (new likes only, not self) | `{ postId, commentId, user: PostAuthor, likeCount }` |
| `post:counts` | post author | `{ postId, likeCount, commentCount }` |

If the post author is also the one being replied to, they get only
`post:comment_replied` (no duplicate `post:commented`).

## Wiring notes for the web app

- `lib/posts.ts`
  - Use the token on reads when signed in (see TL;DR #2).
  - `createPost` / `updatePost`: stop sending `imageUrl` strings; use FormData
    as above. Add `type` and `visibility` to the form (defaults `story` /
    `public`).
  - New helpers: `likePost/unlikePost`, `savePost/unsavePost`,
    `listSavedPosts`, `reportPost`, `listReplies`, `replyToComment`,
    `likeComment/unlikeComment`.
- `components/posts.tsx`
  - `canManage` can use `post.isOwner || user.role === 'admin'`.
  - Show `post.title ?? ''`; for `type === 'status'` render as a short card.
  - Use `likeCount`/`isLiked`/`isSaved`/`commentCount` directly from the post.
  - Comments: render `replies` under each comment and a "View more replies"
    link → `/replies?page=…`. Handle `isDeleted` placeholders.
- `my-profile.tsx` **Posts tab** (currently local state): load
  `GET /posts?userId=<me>&page=1&limit=10` with the token — returns all of
  my posts including private/friends ones. A status composer can post
  `{ type: 'status', description, visibility }`.
- `profile-view.tsx` (other member, currently mock): `GET /posts?userId=<theirId>`
  with the token — the API filters to what the viewer may see.
- Saved tab: `GET /posts/saved`.

## Rate limits

Writes 30/min · likes & saves 20/min · reports 5 per 10 min (per IP) → 429 `TOO_MANY_REQUESTS`.

## Legacy data

`user_posts` / `user_posts_comments` from the old site are imported by
`npm run posts:migrate-legacy` (on the server: `node dist/scripts/migrate-legacy-posts.js`):

- Run with `--dry-run` first; it prints the plan and skip reasons.
- Idempotent: every imported row is logged in `legacy_posts_import`.
- Rows of deleted/missing users are skipped; so are empty rows and comments
  whose post was not imported. HTML is stripped (old XSS).
- Imported posts: `type` = `story` when the legacy title is non-empty, else
  `status`; `visibility` = `public`; `source` = `legacy`. Comments are top-level.
- **Dates**: legacy dates have no year ("November 21 10:15:33 am"). The year
  is the import year, or the previous year if that would be in the future. A
  comment is never earlier than its post (it takes the post's year, +1 if
  needed, else the post date). Unparseable dates → import time.
- **Pictures**: pass `--media-base=https://<old-site>`; each
  `<media-base>/users/{id}/...` is HEAD-checked and kept only if it answers
  200 with an image type, otherwise `imageUrl` is `null`. Without
  `--media-base` all legacy pictures become `null`. Only image extensions are
  considered (the old upload accepted any file). `--no-check` skips the HEAD.
