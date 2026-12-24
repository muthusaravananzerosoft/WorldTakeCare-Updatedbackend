-- Admin-managed member traits — replaces the hardcoded TRAIT_OPTIONS constant.
-- GET /reference/options reads this table; admins manage rows via /admin/traits.
-- Apply on the dev DB and the production DB in phpMyAdmin (or `mysql < this file`).
-- Safe to re-run: CREATE TABLE IF NOT EXISTS + INSERT IGNORE.

CREATE TABLE IF NOT EXISTS `traits` (
  `trait_id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `value` VARCHAR(80) NOT NULL COMMENT 'stable key stored on member profiles',
  `label` VARCHAR(120) NOT NULL,
  `sort_order` INT NOT NULL DEFAULT 0,
  `active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`trait_id`),
  UNIQUE KEY `uq_traits_value` (`value`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

INSERT IGNORE INTO `traits` (`value`, `label`, `sort_order`) VALUES
  ('non_smoker', 'Non-Smoker', 1),
  ('smoker', 'Smoker', 2),
  ('social_smoker', 'Social Smoker', 3),
  ('non_drinker', 'Non-Drinker', 4),
  ('social_drinker', 'Social Drinker', 5),
  ('drinks_regularly', 'Drinks Regularly', 6),
  ('vegetarian', 'Vegetarian', 7),
  ('vegan', 'Vegan', 8),
  ('non_vegetarian', 'Non-Vegetarian', 9),
  ('have_children', 'Have Children', 10),
  ('fitness', 'Fitness', 11),
  ('gym', 'Gym', 12),
  ('yoga', 'Yoga', 13),
  ('pet_lover', 'Pet Lover', 14),
  ('dog_person', 'Dog Person', 15),
  ('cat_person', 'Cat Person', 16),
  ('tourist_guide', 'Tourist Guide', 17),
  ('photographer', 'Photographer', 18),
  ('foodie', 'Foodie', 19),
  ('adventurer', 'Adventurer', 20),
  ('beach_lover', 'Beach Lover', 21),
  ('hiking', 'Hiking', 22),
  ('trekking', 'Trekking', 23),
  ('music_lover', 'Music Lover', 24),
  ('reader', 'Reader', 25),
  ('gamer', 'Gamer', 26);
