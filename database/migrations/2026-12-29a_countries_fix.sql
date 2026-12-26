-- Country-list reconciliation — restores legacy `countries` rows that were
-- missing from the seed dump but present in older backups / the live site,
-- adds the few ISO codes the new frontend lists that have no DB row yet, and
-- fixes stale ISO codes inherited from the legacy data.
-- Apply on the dev DB and the production DB in phpMyAdmin (or `mysql < this file`).
-- Safe to re-run: INSERT ... ON DUPLICATE KEY + UPDATE statements are idempotent.
--
-- Background: registration and profile saves resolve `countryCode` against
-- this table — a code with no row is rejected as "Unknown country code".
-- Rows with an empty `code` were also invisible in the edit-profile dropdown
-- (the UI filters to coded countries) — Afghanistan and Zimbabwe were hidden.

-- ---- Missing rows the client had in earlier/live data ----------------------

INSERT INTO `countries` (`con_id`, `code`, `name`, `call_code`, `body`, `flag`, `continent`, `display_order`) VALUES
  (180, 'RE', 'Réunion', 262, '', '', 0, 0),
  (238, 'VG', 'Virgin Islands, British', 1, '', '', 0, 0),
  (239, 'VI', 'Virgin Islands, U.S.', 1, '', '', 0, 0)
ON DUPLICATE KEY UPDATE code = VALUES(code), name = VALUES(name), call_code = VALUES(call_code);

-- New rows for ISO codes the new frontend offers that the legacy list lacked.
INSERT INTO `countries` (`con_id`, `code`, `name`, `call_code`, `body`, `flag`, `continent`, `display_order`) VALUES
  (245, 'XK', 'Kosovo', 383, '', '', 0, 0),
  (246, 'SS', 'South Sudan', 211, '', '', 0, 0),
  (247, 'CW', 'Curaçao', 599, '', '', 0, 0)
ON DUPLICATE KEY UPDATE code = VALUES(code), name = VALUES(name), call_code = VALUES(call_code);

-- ---- Stale ISO codes inherited from the legacy dump -------------------------

-- Empty code hid the row from code-driven dropdowns entirely.
UPDATE `countries` SET `code` = 'AF', `call_code` = 93  WHERE `con_id` = 1   AND (`code` = '' OR `code` IS NULL); -- Afghanistan
UPDATE `countries` SET `code` = 'ZW', `call_code` = 263 WHERE `con_id` = 244 AND (`code` = '' OR `code` IS NULL); -- Zimbabwe

-- Bolivia carried 'BI' — a duplicate of Burundi's real ISO code.
UPDATE `countries` SET `code` = 'BO' WHERE `con_id` = 27 AND `code` = 'BI'; -- Bolivia

-- India's call_code was 0 in the dump.
UPDATE `countries` SET `call_code` = 91 WHERE `con_id` = 102 AND `call_code` = 0; -- India
