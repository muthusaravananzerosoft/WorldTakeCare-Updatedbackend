-- Guide booking requests: a member asks a published guide for a date range;
-- the guide accepts or declines. Apply on dev and production in phpMyAdmin.
-- Safe to re-run: CREATE TABLE uses IF NOT EXISTS.

CREATE TABLE IF NOT EXISTS `guide_bookings` (
  `booking_id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `member_id` BIGINT NOT NULL COMMENT 'FK user.use_id — traveller making the request',
  `guide_id` BIGINT NOT NULL COMMENT 'FK user.use_id — guide who must respond',
  `start_date` DATE NOT NULL,
  `end_date` DATE NOT NULL,
  `travelers` INT UNSIGNED NOT NULL DEFAULT 1,
  `meeting_point` VARCHAR(160) NULL DEFAULT NULL,
  `message` VARCHAR(2000) NULL DEFAULT NULL,
  `status` ENUM('pending', 'accepted', 'declined', 'cancelled') NOT NULL DEFAULT 'pending',
  `requested_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `responded_at` TIMESTAMP NULL DEFAULT NULL COMMENT 'accept/decline/cancel time',
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`booking_id`),
  KEY `idx_guide_bookings_member` (`member_id`, `status`, `requested_at`),
  KEY `idx_guide_bookings_guide` (`guide_id`, `status`, `requested_at`),
  KEY `idx_guide_bookings_dates` (`guide_id`, `start_date`, `end_date`),
  CONSTRAINT `fk_guide_bookings_member` FOREIGN KEY (`member_id`) REFERENCES `user` (`use_id`) ON DELETE CASCADE,
  CONSTRAINT `fk_guide_bookings_guide` FOREIGN KEY (`guide_id`) REFERENCES `user` (`use_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
