-- Member profile media gallery — photos and videos a member uploads from the
-- Edit Profile "Upload Media" section. Shown on the member's public profile
-- page (Photos / Videos) instead of their posts feed.
-- Apply on the dev DB and the production DB in phpMyAdmin (or `mysql < this file`).
-- Safe to re-run: CREATE TABLE IF NOT EXISTS.

CREATE TABLE IF NOT EXISTS `member_media` (
  `media_id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT NOT NULL COMMENT 'FK user.use_id — owner',
  `kind` ENUM('image', 'video') NOT NULL,
  `url` VARCHAR(500) NOT NULL COMMENT 'public URL (/uploads/member-media/<user>/…)',
  `mime_type` VARCHAR(100) NOT NULL COMMENT 'verified content type — never the declared one',
  `size_bytes` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`media_id`),
  KEY `idx_member_media_user` (`user_id`, `kind`, `created_at`),
  CONSTRAINT `fk_member_media_user` FOREIGN KEY (`user_id`) REFERENCES `user` (`use_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
