-- Favorites: dedupe + unique key on (use_id, fuse_id).
-- The legacy table only has a PRIMARY KEY on fav_id, so PHP's check-then-insert
-- could create duplicates under concurrent clicks. Remove any existing
-- duplicate rows first (keeps the oldest fav_id), then enforce uniqueness so
-- INSERT IGNORE in favorite.repository is the final guard.
-- Apply on the `worldtakecare` dev DB and the production DB in phpMyAdmin.

DELETE f1 FROM favorites f1
JOIN favorites f2
  ON f1.use_id = f2.use_id
 AND f1.fuse_id = f2.fuse_id
 AND f1.fav_id > f2.fav_id;

ALTER TABLE `favorites`
  ADD UNIQUE KEY `uq_favorites_owner_target` (`use_id`, `fuse_id`);
