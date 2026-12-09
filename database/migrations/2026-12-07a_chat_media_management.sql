-- Chat extras: media attachments, delete-for-everyone, edits, reactions
-- and pins. Notifications stay in-app via Socket.IO — no push token store.
-- Apply on the dev DB and the production DB in phpMyAdmin (or `mysql < this file`).
-- Safe to re-run: ALTERs are guarded by information_schema checks.

-- 1) Media message kinds on top of text/call/system.
ALTER TABLE `chat_messages`
  MODIFY COLUMN `kind` ENUM('text', 'call', 'system', 'image', 'video', 'file')
    NOT NULL DEFAULT 'text';

-- 2) Edit + delete-for-everyone tombstone columns (guarded for re-runs).
SET @has_edited := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
   WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'chat_messages'
     AND COLUMN_NAME = 'edited_at'
);
SET @sql := IF(@has_edited = 0,
  'ALTER TABLE `chat_messages` ADD COLUMN `edited_at` DATETIME(3) NULL DEFAULT NULL AFTER `client_msg_id`',
  'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @has_deleted := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
   WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'chat_messages'
     AND COLUMN_NAME = 'deleted_for_all_at'
);
SET @sql := IF(@has_deleted = 0,
  'ALTER TABLE `chat_messages` ADD COLUMN `deleted_for_all_at` DATETIME(3) NULL DEFAULT NULL AFTER `edited_at`',
  'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- 3) Uploaded chat files. `storage_key` is a path under CHAT_STORAGE_DIR —
--    files are NEVER served from the public /uploads static mount; they are
--    streamed through GET /chat/attachments/{id} after a membership check.
--    `msg_id` links the upload once the message is created (orphan uploads
--    stay NULL until then).
CREATE TABLE IF NOT EXISTS `chat_attachments` (
  `att_id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `conv_id` BIGINT UNSIGNED NOT NULL,
  `uploader_id` BIGINT NOT NULL COMMENT 'FK user.use_id',
  `msg_id` BIGINT UNSIGNED NULL DEFAULT NULL COMMENT 'set once the message is sent',
  `kind` ENUM('image', 'video', 'file') NOT NULL DEFAULT 'file',
  `file_name` VARCHAR(255) NOT NULL,
  `mime_type` VARCHAR(100) NOT NULL,
  `size_bytes` BIGINT UNSIGNED NOT NULL,
  `storage_key` VARCHAR(255) NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`att_id`),
  KEY `idx_chat_attachments_conv` (`conv_id`),
  KEY `idx_chat_attachments_msg` (`msg_id`),
  CONSTRAINT `fk_chat_attachments_conv` FOREIGN KEY (`conv_id`) REFERENCES `chat_conversations` (`conv_id`) ON DELETE CASCADE,
  CONSTRAINT `fk_chat_attachments_uploader` FOREIGN KEY (`uploader_id`) REFERENCES `user` (`use_id`) ON DELETE CASCADE,
  CONSTRAINT `fk_chat_attachments_msg` FOREIGN KEY (`msg_id`) REFERENCES `chat_messages` (`msg_id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 4) Reactions — one emoji per user per message; changing emoji = upsert.
CREATE TABLE IF NOT EXISTS `chat_message_reactions` (
  `msg_id` BIGINT UNSIGNED NOT NULL,
  `user_id` BIGINT NOT NULL,
  `emoji` VARCHAR(16) NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`msg_id`, `user_id`),
  KEY `idx_chat_reactions_user` (`user_id`),
  CONSTRAINT `fk_chat_reactions_msg` FOREIGN KEY (`msg_id`) REFERENCES `chat_messages` (`msg_id`) ON DELETE CASCADE,
  CONSTRAINT `fk_chat_reactions_user` FOREIGN KEY (`user_id`) REFERENCES `user` (`use_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 5) Pinned messages — per conversation, either participant may pin/unpin.
CREATE TABLE IF NOT EXISTS `chat_message_pins` (
  `conv_id` BIGINT UNSIGNED NOT NULL,
  `msg_id` BIGINT UNSIGNED NOT NULL,
  `pinned_by` BIGINT NOT NULL COMMENT 'FK user.use_id',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`conv_id`, `msg_id`),
  KEY `idx_chat_pins_msg` (`msg_id`),
  CONSTRAINT `fk_chat_pins_conv` FOREIGN KEY (`conv_id`) REFERENCES `chat_conversations` (`conv_id`) ON DELETE CASCADE,
  CONSTRAINT `fk_chat_pins_msg` FOREIGN KEY (`msg_id`) REFERENCES `chat_messages` (`msg_id`) ON DELETE CASCADE,
  CONSTRAINT `fk_chat_pins_user` FOREIGN KEY (`pinned_by`) REFERENCES `user` (`use_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- Note: notifications are in-app via Socket.IO (message:new + unread counts).
-- No external push provider / device token store is used.
