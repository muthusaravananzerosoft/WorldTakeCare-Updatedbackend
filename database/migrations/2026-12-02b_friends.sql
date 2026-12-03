-- Friends: member/guide friend requests + symmetric friendships.
-- Apply on the dev DB and the production DB in phpMyAdmin (or `mysql < this file`).
-- Safe to re-run: every statement uses IF NOT EXISTS.
--
-- Replaces the legacy `friend_request` table (pending only, no keys) and the
-- `user.friends` CSV column. Both legacy objects are left untouched; copy their
-- data with `npm run friends:migrate-legacy` (see documentation/friends.md).
--
-- Friendships are independent of member↔guide `connections`. Chat, calls and
-- presence allow a pair when EITHER an accepted connection OR a friendship
-- exists, and nobody blocked the other (`user_blocks`).

-- 1) One row per friend pair. The smaller user id is always `user_low`, so a
--    pair can never be stored twice and unfriend is always both-sided.
CREATE TABLE IF NOT EXISTS `friendships` (
  `user_low` BIGINT NOT NULL COMMENT 'FK user.use_id — smaller id of the pair',
  `user_high` BIGINT NOT NULL COMMENT 'FK user.use_id — larger id of the pair',
  `source` ENUM('request', 'legacy') NOT NULL DEFAULT 'request',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`user_low`, `user_high`),
  KEY `idx_friendships_high` (`user_high`, `user_low`),
  CONSTRAINT `chk_friendships_order` CHECK (`user_low` < `user_high`),
  CONSTRAINT `fk_friendships_low` FOREIGN KEY (`user_low`) REFERENCES `user` (`use_id`) ON DELETE CASCADE,
  CONSTRAINT `fk_friendships_high` FOREIGN KEY (`user_high`) REFERENCES `user` (`use_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 2) Friend requests. History rows (accepted/declined/cancelled) are kept for
--    the 24h re-send cooldown; `pending_key` is "<minId>:<maxId>" only while
--    pending, so at most ONE pending request can exist per pair (either
--    direction). NULLs never collide in a UNIQUE index.
CREATE TABLE IF NOT EXISTS `friend_requests` (
  `request_id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `requester_id` BIGINT NOT NULL COMMENT 'FK user.use_id — who sent it',
  `recipient_id` BIGINT NOT NULL COMMENT 'FK user.use_id — who must respond',
  `status` ENUM('pending', 'accepted', 'declined', 'cancelled') NOT NULL DEFAULT 'pending',
  `source` ENUM('request', 'legacy') NOT NULL DEFAULT 'request',
  `pending_key` VARCHAR(64) GENERATED ALWAYS AS (
    IF(`status` = 'pending',
       CONCAT(LEAST(`requester_id`, `recipient_id`), ':', GREATEST(`requester_id`, `recipient_id`)),
       NULL)
  ) STORED,
  `seen_at` DATETIME(3) NULL DEFAULT NULL COMMENT 'recipient opened the requests list',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `responded_at` DATETIME(3) NULL DEFAULT NULL,
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`request_id`),
  UNIQUE KEY `uq_friend_requests_pending` (`pending_key`),
  KEY `idx_friend_requests_recipient` (`recipient_id`, `status`),
  KEY `idx_friend_requests_requester` (`requester_id`, `status`),
  KEY `idx_friend_requests_pair` (`requester_id`, `recipient_id`, `responded_at`),
  CONSTRAINT `chk_friend_requests_not_self` CHECK (`requester_id` <> `recipient_id`),
  CONSTRAINT `fk_friend_requests_requester` FOREIGN KEY (`requester_id`) REFERENCES `user` (`use_id`) ON DELETE CASCADE,
  CONSTRAINT `fk_friend_requests_recipient` FOREIGN KEY (`recipient_id`) REFERENCES `user` (`use_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 3) Legacy import log — one row per pair the ETL already copied, so re-running
--    `npm run friends:migrate-legacy` never re-adds a friendship someone has
--    since removed, or a request someone has since declined.
CREATE TABLE IF NOT EXISTS `legacy_friends_import` (
  `pair_key` VARCHAR(64) NOT NULL COMMENT '"<minId>:<maxId>"',
  `kind` ENUM('friendship', 'request') NOT NULL,
  `imported_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`pair_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
