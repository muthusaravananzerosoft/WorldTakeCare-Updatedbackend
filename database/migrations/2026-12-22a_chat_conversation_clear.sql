-- Clear-chat-for-me: DELETE /chat/conversations/:id sets a per-participant
-- `cleared_before_message_id` pointer; messages with msg_id <= the pointer are
-- hidden for that user only (inbox row, history, search, pins, unread count).
-- The other participant keeps the full history, and a new message from them
-- makes the conversation reappear in the clearer`s inbox.
-- Apply on the dev DB and the production DB in phpMyAdmin (or `mysql < this file`).
--
-- Safe to re-run: the column add checks information_schema first (works on
-- MySQL 8 and MariaDB 10.2+, which do not share an `ADD COLUMN IF NOT EXISTS` syntax).

SET @sql := (SELECT IF(COUNT(*) = 0,
  "ALTER TABLE `chat_conversation_participants` ADD COLUMN `cleared_before_message_id` BIGINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'clear chat for me: hide msg_id <= this for this user' AFTER `last_read_at`",
  'SELECT 1') FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'chat_conversation_participants' AND COLUMN_NAME = 'cleared_before_message_id');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
