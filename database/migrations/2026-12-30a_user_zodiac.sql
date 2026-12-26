-- Optional zodiac override on member profiles.
-- NULL (default) → the API derives the signs from dob (legacy behaviour).
-- Set → the member's own choice wins (Edit Profile "Zodiac sign" field).
-- Stored as JSON: {"chinese":"Rabbit","roman":"Aries"}.
-- Apply on the dev DB and the production DB in phpMyAdmin (or `mysql < this file`).

ALTER TABLE `user`
  ADD COLUMN IF NOT EXISTS `zodiac` VARCHAR(120) NULL DEFAULT NULL
    COMMENT 'optional JSON {"chinese","roman"} override — null derives from dob'
  AFTER `fdob_nationality_id`;
