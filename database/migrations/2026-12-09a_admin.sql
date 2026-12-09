-- Admin module: contact message inbox + admin audit log.
-- Apply on the dev DB and the production DB in phpMyAdmin (or `mysql < this file`).
-- Safe to re-run: CREATE TABLE IF NOT EXISTS everywhere.

-- 1) Public contact form submissions. Until now POST /contact only emailed
--    the admin inbox; rows are now stored too so GET /admin/contact-messages
--    can show a persistent inbox with read/unread state.
CREATE TABLE IF NOT EXISTS `contact_messages` (
  `msg_id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(120) NOT NULL,
  `email` VARCHAR(190) NOT NULL,
  `subject` VARCHAR(255) NOT NULL,
  `message` TEXT NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `read_at` DATETIME(3) NULL DEFAULT NULL,
  PRIMARY KEY (`msg_id`),
  KEY `idx_contact_messages_read` (`read_at`),
  KEY `idx_contact_messages_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 2) Admin audit trail — every member moderation action + role change is
--    logged (who did it, on whom, when). Powers accountability and the
--    member detail "history" section.
CREATE TABLE IF NOT EXISTS `admin_audit_log` (
  `log_id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `admin_id` BIGINT NOT NULL COMMENT 'FK user.use_id — acting admin',
  `action` VARCHAR(40) NOT NULL COMMENT 'suspend|unsuspend|delete|restore|activate|role_change',
  `target_user_id` BIGINT NOT NULL COMMENT 'FK user.use_id — member acted on',
  `detail` VARCHAR(255) NULL DEFAULT NULL COMMENT 'e.g. role: member -> admin',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`log_id`),
  KEY `idx_admin_audit_target` (`target_user_id`),
  KEY `idx_admin_audit_admin` (`admin_id`),
  CONSTRAINT `fk_admin_audit_admin` FOREIGN KEY (`admin_id`) REFERENCES `user` (`use_id`) ON DELETE CASCADE,
  CONSTRAINT `fk_admin_audit_target` FOREIGN KEY (`target_user_id`) REFERENCES `user` (`use_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
