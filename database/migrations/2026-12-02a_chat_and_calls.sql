-- Realtime chat, messages, WebRTC call logs, user blocks and presence (Socket.io).
-- Apply on the dev DB and the production DB in phpMyAdmin (or `mysql < this file`).
-- Safe to re-run: every statement uses IF NOT EXISTS.
--
-- Names are prefixed `chat_` / `call_` so they never collide with the legacy
-- `chat`, `chat_new`, `peer_chat` and `video_chat` tables (left untouched).
--
-- Who may chat/call is NOT stored here: the gate is an `accepted` row in
-- `connections` (either direction) and no row in `user_blocks` either way.

-- 1) One row per conversation. 1:1 chats use `direct_key` = "<minUserId>:<maxUserId>"
--    so the same pair can never get two conversations.
CREATE TABLE IF NOT EXISTS `chat_conversations` (
  `conv_id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `type` ENUM('direct') NOT NULL DEFAULT 'direct',
  `direct_key` VARCHAR(64) NULL DEFAULT NULL COMMENT 'minUserId:maxUserId for direct chats',
  `last_message_id` BIGINT UNSIGNED NULL DEFAULT NULL,
  `last_message_at` DATETIME(3) NULL DEFAULT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`conv_id`),
  UNIQUE KEY `uq_chat_conversations_direct` (`direct_key`),
  KEY `idx_chat_conversations_last` (`last_message_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 2) Members of a conversation + per-user receipt pointers (delivered/read are
--    monotonic message ids — cheap receipts for 1:1 chat, no per-message rows).
CREATE TABLE IF NOT EXISTS `chat_conversation_participants` (
  `conv_id` BIGINT UNSIGNED NOT NULL,
  `user_id` BIGINT NOT NULL COMMENT 'FK user.use_id',
  `last_delivered_message_id` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `last_read_message_id` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `last_read_at` DATETIME(3) NULL DEFAULT NULL,
  `joined_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`conv_id`, `user_id`),
  KEY `idx_chat_participants_user` (`user_id`, `conv_id`),
  CONSTRAINT `fk_chat_participants_conv` FOREIGN KEY (`conv_id`) REFERENCES `chat_conversations` (`conv_id`) ON DELETE CASCADE,
  CONSTRAINT `fk_chat_participants_user` FOREIGN KEY (`user_id`) REFERENCES `user` (`use_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 3) Messages. kind: text = typed by a member, call = call summary
--    (missed/rejected/completed...) with details in `meta` JSON.
--    `client_msg_id` = the sender's temp id → idempotent retries (no duplicates).
CREATE TABLE IF NOT EXISTS `chat_messages` (
  `msg_id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `conv_id` BIGINT UNSIGNED NOT NULL,
  `sender_id` BIGINT NOT NULL COMMENT 'FK user.use_id',
  `kind` ENUM('text', 'call', 'system') NOT NULL DEFAULT 'text',
  `body` TEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci NOT NULL,
  `meta` LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL DEFAULT NULL COMMENT 'JSON (call details)',
  `client_msg_id` VARCHAR(64) NULL DEFAULT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`msg_id`),
  KEY `idx_chat_messages_conv` (`conv_id`, `msg_id`),
  KEY `idx_chat_messages_sender` (`sender_id`),
  UNIQUE KEY `uq_chat_messages_client` (`sender_id`, `client_msg_id`),
  CONSTRAINT `fk_chat_messages_conv` FOREIGN KEY (`conv_id`) REFERENCES `chat_conversations` (`conv_id`) ON DELETE CASCADE,
  CONSTRAINT `fk_chat_messages_sender` FOREIGN KEY (`sender_id`) REFERENCES `user` (`use_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 4) "Delete for me" — soft delete per user; the other side still sees the message.
CREATE TABLE IF NOT EXISTS `chat_message_deletions` (
  `msg_id` BIGINT UNSIGNED NOT NULL,
  `user_id` BIGINT NOT NULL,
  `deleted_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`msg_id`, `user_id`),
  KEY `idx_chat_deletions_user` (`user_id`),
  CONSTRAINT `fk_chat_deletions_msg` FOREIGN KEY (`msg_id`) REFERENCES `chat_messages` (`msg_id`) ON DELETE CASCADE,
  CONSTRAINT `fk_chat_deletions_user` FOREIGN KEY (`user_id`) REFERENCES `user` (`use_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 5) Audio/video call log (one row per call attempt). `call_uuid` is the
--    one-time callId clients see; signaling is only relayed for that id.
CREATE TABLE IF NOT EXISTS `call_logs` (
  `call_log_id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `call_uuid` CHAR(36) NOT NULL,
  `conv_id` BIGINT UNSIGNED NULL DEFAULT NULL,
  `caller_id` BIGINT NOT NULL COMMENT 'FK user.use_id',
  `callee_id` BIGINT NOT NULL COMMENT 'FK user.use_id',
  `call_type` ENUM('video', 'audio') NOT NULL DEFAULT 'video',
  `status` ENUM('ringing', 'ongoing', 'completed', 'missed', 'rejected', 'cancelled', 'busy', 'failed') NOT NULL DEFAULT 'ringing',
  `end_reason` VARCHAR(32) NULL DEFAULT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT 'invite time',
  `answered_at` DATETIME(3) NULL DEFAULT NULL,
  `ended_at` DATETIME(3) NULL DEFAULT NULL,
  `duration_sec` INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (`call_log_id`),
  UNIQUE KEY `uq_call_logs_uuid` (`call_uuid`),
  KEY `idx_call_logs_caller` (`caller_id`, `call_log_id`),
  KEY `idx_call_logs_callee` (`callee_id`, `call_log_id`),
  KEY `idx_call_logs_conv` (`conv_id`),
  CONSTRAINT `fk_call_logs_conv` FOREIGN KEY (`conv_id`) REFERENCES `chat_conversations` (`conv_id`) ON DELETE SET NULL,
  CONSTRAINT `fk_call_logs_caller` FOREIGN KEY (`caller_id`) REFERENCES `user` (`use_id`) ON DELETE CASCADE,
  CONSTRAINT `fk_call_logs_callee` FOREIGN KEY (`callee_id`) REFERENCES `user` (`use_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 6) Member blocks (no block concept existed). Either direction stops chat + calls.
CREATE TABLE IF NOT EXISTS `user_blocks` (
  `blocker_id` BIGINT NOT NULL COMMENT 'FK user.use_id — who blocked',
  `blocked_id` BIGINT NOT NULL COMMENT 'FK user.use_id — who is blocked',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`blocker_id`, `blocked_id`),
  KEY `idx_user_blocks_blocked` (`blocked_id`),
  CONSTRAINT `fk_user_blocks_blocker` FOREIGN KEY (`blocker_id`) REFERENCES `user` (`use_id`) ON DELETE CASCADE,
  CONSTRAINT `fk_user_blocks_blocked` FOREIGN KEY (`blocked_id`) REFERENCES `user` (`use_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 7) Last seen (online state itself lives in memory = open sockets).
CREATE TABLE IF NOT EXISTS `user_presence` (
  `user_id` BIGINT NOT NULL,
  `last_seen_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`user_id`),
  CONSTRAINT `fk_user_presence_user` FOREIGN KEY (`user_id`) REFERENCES `user` (`use_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
