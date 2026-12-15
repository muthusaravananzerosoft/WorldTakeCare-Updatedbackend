-- In-app notification feed (bell). One row per recipient.
-- Apply on the dev DB and the production DB in phpMyAdmin (or `mysql < this file`).
-- Safe to re-run: CREATE TABLE IF NOT EXISTS.
--
-- Socket.io (`notification:new`) is only the live push. This table is the
-- source of history and unread counts. Do not copy anything from the legacy
-- PHP app — there was no notifications table.
--
-- `unread_key` is unique only while the row is unread AND an entity is set,
-- so a second friend request / message for the same entity updates (or is
-- rejected) instead of stacking duplicate unread bell items.

CREATE TABLE IF NOT EXISTS `notifications` (
  `notif_id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT NOT NULL COMMENT 'FK user.use_id — recipient',
  `actor_id` BIGINT NULL DEFAULT NULL COMMENT 'FK user.use_id — who caused it; NULL = system',
  `kind` ENUM(
    'friend_request',
    'friend_accepted',
    'friend_declined',
    'friend_cancelled',
    'friend_removed',
    'message',
    'post_liked',
    'post_commented',
    'post_comment_replied',
    'post_comment_liked',
    'system'
  ) NOT NULL,
  `title` VARCHAR(160) NOT NULL,
  `body` VARCHAR(255) NULL DEFAULT NULL,
  `href` VARCHAR(255) NULL DEFAULT NULL COMMENT 'web path, e.g. /friends/#incoming',
  `entity_type` VARCHAR(32) NULL DEFAULT NULL COMMENT 'friend_request, friendship, conversation, message, post, comment',
  `entity_id` BIGINT UNSIGNED NULL DEFAULT NULL,
  `unread_key` VARCHAR(80) GENERATED ALWAYS AS (
    IF(`read_at` IS NULL AND `entity_type` IS NOT NULL AND `entity_id` IS NOT NULL,
       CONCAT(`user_id`, ':', `kind`, ':', `entity_type`, ':', `entity_id`),
       NULL)
  ) STORED,
  `read_at` DATETIME(3) NULL DEFAULT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`notif_id`),
  UNIQUE KEY `uq_notifications_unread` (`unread_key`),
  KEY `idx_notifications_user_created` (`user_id`, `created_at`),
  KEY `idx_notifications_user_unread` (`user_id`, `read_at`),
  CONSTRAINT `fk_notifications_user` FOREIGN KEY (`user_id`) REFERENCES `user` (`use_id`) ON DELETE CASCADE,
  CONSTRAINT `fk_notifications_actor` FOREIGN KEY (`actor_id`) REFERENCES `user` (`use_id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
