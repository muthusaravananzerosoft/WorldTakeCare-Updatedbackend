-- Posts v2: story/status types, visibility, one-level replies, likes, saves,
-- reports and the legacy-posts import log.
-- Run AFTER 2026-12-02a_chat_and_calls.sql (user_blocks) and
-- 2026-12-02b_friends.sql (friendships) — visibility uses both tables.
-- Apply on the dev DB and the production DB in phpMyAdmin (or `mysql < this file`).
--
-- Safe to re-run: new tables use IF NOT EXISTS and every column/index/FK
-- change first checks information_schema (works on MySQL 8 and MariaDB 10.2+,
-- which do not share an `ADD COLUMN IF NOT EXISTS` syntax).
-- Existing rows become type = 'story', visibility = 'public' (current behaviour).

-- ---- posts: type + visibility + source; title optional (status posts) ----
SET @sql := (SELECT IF(COUNT(*) = 0,
  "ALTER TABLE `posts` ADD COLUMN `type` ENUM('story', 'status') NOT NULL DEFAULT 'story' AFTER `user_id`",
  'SELECT 1') FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'posts' AND COLUMN_NAME = 'type');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql := (SELECT IF(COUNT(*) = 0,
  "ALTER TABLE `posts` ADD COLUMN `visibility` ENUM('public', 'friends', 'private') NOT NULL DEFAULT 'public' AFTER `type`",
  'SELECT 1') FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'posts' AND COLUMN_NAME = 'visibility');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql := (SELECT IF(COUNT(*) = 0,
  "ALTER TABLE `posts` ADD COLUMN `source` ENUM('app', 'legacy') NOT NULL DEFAULT 'app' AFTER `reading_time_min`",
  'SELECT 1') FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'posts' AND COLUMN_NAME = 'source');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- Status posts have no title. MODIFY is idempotent.
ALTER TABLE `posts` MODIFY `title` VARCHAR(300) NULL DEFAULT NULL;

SET @sql := (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE `posts` ADD KEY `idx_posts_user_created` (`user_id`, `created_at`)',
  'SELECT 1') FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'posts' AND INDEX_NAME = 'idx_posts_user_created');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql := (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE `posts` ADD KEY `idx_posts_visibility_created` (`visibility`, `created_at`)',
  'SELECT 1') FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'posts' AND INDEX_NAME = 'idx_posts_visibility_created');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- ---- post_comments: one-level replies + soft delete ----
SET @sql := (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE `post_comments` ADD COLUMN `parent_comment_id` INT UNSIGNED NULL DEFAULT NULL AFTER `post_id`',
  'SELECT 1') FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'post_comments' AND COLUMN_NAME = 'parent_comment_id');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql := (SELECT IF(COUNT(*) = 0,
  "ALTER TABLE `post_comments` ADD COLUMN `deleted_at` TIMESTAMP NULL DEFAULT NULL COMMENT 'soft delete: top-level comment that still has replies'",
  'SELECT 1') FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'post_comments' AND COLUMN_NAME = 'deleted_at');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql := (SELECT IF(COUNT(*) = 0,
  "ALTER TABLE `post_comments` ADD COLUMN `source` ENUM('app', 'legacy') NOT NULL DEFAULT 'app'",
  'SELECT 1') FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'post_comments' AND COLUMN_NAME = 'source');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql := (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE `post_comments` ADD KEY `idx_comments_parent` (`parent_comment_id`, `created_at`)',
  'SELECT 1') FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'post_comments' AND INDEX_NAME = 'idx_comments_parent');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql := (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE `post_comments` ADD CONSTRAINT `fk_comments_parent` FOREIGN KEY (`parent_comment_id`) REFERENCES `post_comments` (`comment_id`) ON DELETE CASCADE',
  'SELECT 1') FROM information_schema.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'post_comments' AND CONSTRAINT_NAME = 'fk_comments_parent');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- ---- likes ----
CREATE TABLE IF NOT EXISTS `post_likes` (
  `post_id` INT UNSIGNED NOT NULL,
  `user_id` BIGINT NOT NULL COMMENT 'FK user.use_id — who liked',
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`post_id`, `user_id`),
  KEY `idx_post_likes_user` (`user_id`),
  CONSTRAINT `fk_post_likes_post` FOREIGN KEY (`post_id`) REFERENCES `posts` (`post_id`) ON DELETE CASCADE,
  CONSTRAINT `fk_post_likes_user` FOREIGN KEY (`user_id`) REFERENCES `user` (`use_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS `comment_likes` (
  `comment_id` INT UNSIGNED NOT NULL,
  `user_id` BIGINT NOT NULL COMMENT 'FK user.use_id — who liked',
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`comment_id`, `user_id`),
  KEY `idx_comment_likes_user` (`user_id`),
  CONSTRAINT `fk_comment_likes_comment` FOREIGN KEY (`comment_id`) REFERENCES `post_comments` (`comment_id`) ON DELETE CASCADE,
  CONSTRAINT `fk_comment_likes_user` FOREIGN KEY (`user_id`) REFERENCES `user` (`use_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- ---- saved posts (private bookmarks) ----
CREATE TABLE IF NOT EXISTS `post_saves` (
  `user_id` BIGINT NOT NULL COMMENT 'FK user.use_id — who saved',
  `post_id` INT UNSIGNED NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`user_id`, `post_id`),
  KEY `idx_post_saves_post` (`post_id`),
  CONSTRAINT `fk_post_saves_user` FOREIGN KEY (`user_id`) REFERENCES `user` (`use_id`) ON DELETE CASCADE,
  CONSTRAINT `fk_post_saves_post` FOREIGN KEY (`post_id`) REFERENCES `posts` (`post_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- ---- reports (one per user per post) ----
CREATE TABLE IF NOT EXISTS `post_reports` (
  `report_id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `post_id` INT UNSIGNED NOT NULL,
  `reporter_id` BIGINT NOT NULL COMMENT 'FK user.use_id',
  `reason` ENUM('spam', 'harassment', 'hate', 'nudity', 'violence', 'scam', 'misinformation', 'other') NOT NULL,
  `note` VARCHAR(500) NULL DEFAULT NULL,
  `status` ENUM('open', 'reviewed', 'dismissed', 'actioned') NOT NULL DEFAULT 'open',
  `reviewed_by` BIGINT NULL DEFAULT NULL COMMENT 'admin user id',
  `reviewed_at` TIMESTAMP NULL DEFAULT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`report_id`),
  UNIQUE KEY `uq_post_reports_once` (`post_id`, `reporter_id`),
  KEY `idx_post_reports_status` (`status`, `created_at`),
  CONSTRAINT `fk_post_reports_post` FOREIGN KEY (`post_id`) REFERENCES `posts` (`post_id`) ON DELETE CASCADE,
  CONSTRAINT `fk_post_reports_reporter` FOREIGN KEY (`reporter_id`) REFERENCES `user` (`use_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- ---- legacy import log (npm run posts:migrate-legacy) ----
CREATE TABLE IF NOT EXISTS `legacy_posts_import` (
  `kind` ENUM('post', 'comment') NOT NULL,
  `legacy_id` INT NOT NULL COMMENT 'user_posts.web_id / user_posts_comments.web_id',
  `new_id` INT UNSIGNED NULL DEFAULT NULL COMMENT 'posts.post_id / post_comments.comment_id (NULL = skipped)',
  `note` VARCHAR(100) NULL DEFAULT NULL,
  `imported_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`kind`, `legacy_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
