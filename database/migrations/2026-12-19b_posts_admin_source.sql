-- Admin posts: widen posts.source so rows created by an admin account
-- (POST /admin/posts, or POST /posts from an admin login) are durably
-- identifiable as admin-authored — independent of the author's role later.
-- Apply on the dev DB and the production DB in phpMyAdmin (or `mysql < this file`).
--
-- Safe to re-run: MODIFY to the same definition is a no-op, and the enum is
-- only ever widened (existing 'app'/'legacy' values are unaffected).

ALTER TABLE `posts` MODIFY `source` ENUM('app', 'legacy', 'admin') NOT NULL DEFAULT 'app';
