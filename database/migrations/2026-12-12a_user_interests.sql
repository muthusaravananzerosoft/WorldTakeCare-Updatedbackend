-- Free-text member interests (new profile section, replaces the
-- predefined-trait-only picker on the frontend).
--
-- `user.other` is varchar(222) — too small for free-text interest sentences
-- and per-interest match pairs need one row per entry anyway, so interests
-- live in their own table. Existing `user.other` trait data is untouched;
-- matching reads both sources.
-- Apply on the dev DB and the production DB in phpMyAdmin (or `mysql < this file`).

CREATE TABLE IF NOT EXISTS `user_interests` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT NOT NULL COMMENT 'FK user.use_id',
  `interest` VARCHAR(150) NOT NULL COMMENT 'interest text as typed by the member',
  `normalized` VARCHAR(150) NOT NULL COMMENT 'lowercased, single-spaced — dedupe + match key',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_user_interest` (`user_id`, `normalized`),
  KEY `idx_interest_normalized` (`normalized`),
  CONSTRAINT `fk_user_interests_user` FOREIGN KEY (`user_id`) REFERENCES `user` (`use_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
