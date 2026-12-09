-- Posts: video support — `media_type` marks whether image_url points at an
-- image or a video. Existing rows become 'image' (current behaviour preserved).
-- Safe to re-run: the ADD COLUMN is guarded by information_schema.

SET @sql := (SELECT IF(COUNT(*) = 0,
  "ALTER TABLE `posts` ADD COLUMN `media_type` ENUM('image', 'video') NOT NULL DEFAULT 'image' AFTER `image_url`",
  'SELECT 1') FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'posts' AND COLUMN_NAME = 'media_type');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
