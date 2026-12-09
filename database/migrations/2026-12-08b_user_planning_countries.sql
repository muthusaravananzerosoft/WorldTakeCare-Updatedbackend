-- Planning-to-visit countries (new profile section, up to 2 per member).
--
-- Split of the legacy travel pair: `user_visiting_country` now stores ONLY
-- the single "currently visiting" country (fcon1_id; the API caps the field
-- at 1 and clears fcon2_id on save). This new table carries the separate
-- "planning to visit" list — one row per country, like user_country_visited.
-- Apply on the dev DB and the production DB in phpMyAdmin (or `mysql < this file`).

CREATE TABLE IF NOT EXISTS `user_planning_countries` (
  `pc_id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `fuse_id` BIGINT NOT NULL COMMENT 'FK user.use_id',
  `fcon_id` INT UNSIGNED NOT NULL COMMENT 'countries.con_id — plain index only, legacy table may be MyISAM',
  `position` TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'payload order, 0-based',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`pc_id`),
  UNIQUE KEY `uq_planning_user_country` (`fuse_id`, `fcon_id`),
  KEY `idx_planning_country` (`fcon_id`),
  CONSTRAINT `fk_planning_user` FOREIGN KEY (`fuse_id`) REFERENCES `user` (`use_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
