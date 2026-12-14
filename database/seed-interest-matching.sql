-- ============================================================================
-- DEV SEED — interest matching test data (local/dev DB only, NOT for live)
-- ============================================================================
-- Recreates the frontend team's spec scenario so you can test
--   GET /api/v1/discovery/members/matches
--
-- STEP 1: set your login user's email below so their interests get seeded.
-- STEP 2: run this file on the dev DB (phpMyAdmin → Import, or mysql < file).
-- STEP 3: log in as that user and call the matches endpoint.
--
-- Expected priority order for the seeded viewer interests:
--   1. Amrita (TEACHING_MATCH — French tutor + travel/explore matches)
--   2. Bala   (STRONG_MATCH — hiking + travel/explore)
--   3. Chitra (TEACHING_MATCH — teaches programming/full stack)
--   4. Esha   (STRONG_MATCH — also wants to learn French, no teach intent)
--   5. Guna   (trait-only match — has 'Hiking' chip in user.other, no rows
--              in user_interests — proves legacy traits still match)
--   Divya   (cooking + movies — no match → does NOT appear)
--   Farid   (suspended + matching interests → excluded by eligibility)
-- ============================================================================

-- <<<<< SET YOUR LOGIN USER'S EMAIL HERE >>>>>
SET @viewer := (
  SELECT use_id FROM `user` WHERE email = 'tebobav211@micropaste.com' LIMIT 1
);

-- Viewer's interests (the spec example list).
INSERT INTO `user_interests` (`user_id`, `interest`, `normalized`) VALUES
  (@viewer, 'I want to learn French',                  'i want to learn french'),
  (@viewer, 'I want to travel to new places',          'i want to travel to new places'),
  (@viewer, 'I like hiking',                           'i like hiking'),
  (@viewer, 'I want to learn full stack development',  'i want to learn full stack development'),
  (@viewer, 'I want to socialize with people and explore', 'i want to socialize with people and explore');

-- Member A — French tutor + traveller (highest scorer: teaching + 2 strong).
INSERT INTO `user`
  (username, email, password, fname, lname, sex, dob, active, isdel, suspend,
   marital_status, role, roles, registered)
VALUES (NULL, 'match.a@test.local', 'x', 'Amrita', 'Rao', 2, 631152000, 1, 0, 0,
        4, 'member', 3, UNIX_TIMESTAMP());
SET @a := LAST_INSERT_ID();
INSERT INTO `user_interests` (`user_id`, `interest`, `normalized`) VALUES
  (@a, 'I am a French tutor',                    'i am a french tutor'),
  (@a, 'I teach French',                         'i teach french'),
  (@a, 'I like helping people learn languages',  'i like helping people learn languages'),
  (@a, 'I enjoy travelling',                     'i enjoy travelling');

-- Member B — hiker + traveller (several strong matches).
INSERT INTO `user`
  (username, email, password, fname, lname, sex, dob, active, isdel, suspend,
   marital_status, role, roles, registered)
VALUES (NULL, 'match.b@test.local', 'x', 'Bala', 'Krishnan', 1, 662688000, 1, 0, 0,
        4, 'member', 3, UNIX_TIMESTAMP());
SET @b := LAST_INSERT_ID();
INSERT INTO `user_interests` (`user_id`, `interest`, `normalized`) VALUES
  (@b, 'I like hiking',                  'i like hiking'),
  (@b, 'I want to explore new places',   'i want to explore new places'),
  (@b, 'I enjoy travelling',             'i enjoy travelling');

-- Member C — teaches full stack development (teaching match).
INSERT INTO `user`
  (username, email, password, fname, lname, sex, dob, active, isdel, suspend,
   marital_status, role, roles, registered)
VALUES (NULL, 'match.c@test.local', 'x', 'Chitra', 'Menon', 2, 694224000, 1, 0, 0,
        4, 'member', 3, UNIX_TIMESTAMP());
SET @c := LAST_INSERT_ID();
INSERT INTO `user_interests` (`user_id`, `interest`, `normalized`) VALUES
  (@c, 'I am a full stack developer',                               'i am a full stack developer'),
  (@c, 'I teach programming',                                       'i teach programming'),
  (@c, 'I can guide people who want to learn full stack development','i can guide people who want to learn full stack development');

-- Member D — unrelated (must NOT appear in results).
INSERT INTO `user`
  (username, email, password, fname, lname, sex, dob, active, isdel, suspend,
   marital_status, role, roles, registered)
VALUES (NULL, 'match.d@test.local', 'x', 'Divya', 'Sharma', 2, 725760000, 1, 0, 0,
        4, 'member', 3, UNIX_TIMESTAMP());
SET @d := LAST_INSERT_ID();
INSERT INTO `user_interests` (`user_id`, `interest`, `normalized`) VALUES
  (@d, 'I enjoy cooking',         'i enjoy cooking'),
  (@d, 'I like watching movies',  'i like watching movies');

-- Member E — also wants to learn French (shared intent, NO teach → below tutor).
INSERT INTO `user`
  (username, email, password, fname, lname, sex, dob, active, isdel, suspend,
   marital_status, role, roles, registered)
VALUES (NULL, 'match.e@test.local', 'x', 'Esha', 'Pillai', 2, 725760000, 1, 0, 0,
        4, 'member', 3, UNIX_TIMESTAMP());
SET @e := LAST_INSERT_ID();
INSERT INTO `user_interests` (`user_id`, `interest`, `normalized`) VALUES
  (@e, 'I want to learn French too', 'i want to learn french too');

-- Member F — has matching interests but is SUSPENDED (must NOT appear).
INSERT INTO `user`
  (username, email, password, fname, lname, sex, dob, active, isdel, suspend,
   marital_status, role, roles, registered)
VALUES (NULL, 'match.f@test.local', 'x', 'Farid', 'Khan', 1, 631152000, 1, 0, 1,
        4, 'member', 3, UNIX_TIMESTAMP());
SET @f := LAST_INSERT_ID();
INSERT INTO `user_interests` (`user_id`, `interest`, `normalized`) VALUES
  (@f, 'I am a French tutor and hiking guide', 'i am a french tutor and hiking guide');

-- Member G — trait chip only (no user_interests rows) → matches via
-- the legacy `user.other` path as a non-teaching match.
INSERT INTO `user`
  (username, email, password, fname, lname, sex, dob, active, isdel, suspend,
   marital_status, role, roles, registered, `other`)
VALUES (NULL, 'match.g@test.local', 'x', 'Guna', 'Selvan', 1, 725760000, 1, 0, 0,
        4, 'member', 3, UNIX_TIMESTAMP(), 'Hiking');

-- Verify:
--   SELECT * FROM user_interests;
--   SELECT use_id, fname, active, suspend, `other` FROM `user`
--     WHERE email LIKE 'match.%@test.local';
