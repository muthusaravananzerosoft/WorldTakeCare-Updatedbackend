-- Admin-managed site settings — replaces the legacy `worldclock` table
-- (wt/clock.php embed form) and adds the homepage sticky "Play Video" intro.
-- Apply on the dev DB and the production DB in phpMyAdmin (or `mysql < this file`).
-- Safe to re-run: CREATE TABLE IF NOT EXISTS + INSERT ... ON DUPLICATE KEY.

CREATE TABLE IF NOT EXISTS `site_settings` (
  `setting_key` VARCHAR(100) NOT NULL,
  `setting_value` MEDIUMTEXT NULL,
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
    ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`setting_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- Sticky "Play Video" button — NULL = frontend uses its bundled fallback file.
INSERT INTO `site_settings` (`setting_key`, `setting_value`) VALUES
  ('intro_video_url', NULL)
ON DUPLICATE KEY UPDATE setting_value = setting_value;

-- "Time around the world" widget — the exact clocklink embed the legacy site
-- shipped in `worldclock.embed_code` (decoded from the old DB dump).
INSERT INTO `site_settings` (`setting_key`, `setting_value`) VALUES
  ('worldclock_embed', '<iframe scrolling="no" frameborder="no" class="clocks1"  src="https://www.clocklink.com/clocks/HTML5/html5-world.html?New_York&New_Delhi&Beijing&600&blue" ></iframe>')
ON DUPLICATE KEY UPDATE setting_value = setting_value;
