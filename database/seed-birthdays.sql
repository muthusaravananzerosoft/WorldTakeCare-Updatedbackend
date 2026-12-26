-- Test seed: members celebrating their birthday TODAY (dev only — do NOT run on prod).
-- Run in phpMyAdmin on the dev database. Safe to re-run: rows are keyed by
-- fixed use_id values and re-inserted idempotently.
--
-- dob is stored as a Unix epoch (legacy). UNIX_TIMESTAMP(DATE_SUB(CURDATE(),
-- INTERVAL n YEAR)) yields "n years ago today" so the month-day always
-- matches the day you run the seed.
--
-- Expected results after seeding:
--   /users/birthdays → the 6 "Bday Test" members below.
--   Not shown: "Tomorrow" (birthday tomorrow), "Inactive" (active = 0),
--              "Suspended" (suspend = 1), "Deleted" (isdel = 1).
--   "Feb29 Test" shows only on Feb-29, or on Mar-1 of a non-leap year.
--
-- To test the "celebrating with you" section, point YOUR test account's dob
-- at today too:
--   UPDATE `user` SET dob = UNIX_TIMESTAMP(DATE_SUB(CURDATE(), INTERVAL 30 YEAR))
--     WHERE email = 'your-test-account@example.com';
-- Then open /birthdays logged in → the "It's your birthday!" section appears.

DELETE FROM `user` WHERE use_id BETWEEN 90001 AND 90010;

INSERT INTO `user`
  (use_id, username, password, email, fname, lname, sex, marital_status, dob,
   `other`, languages, active, isdel, suspend, roles, role, registered,
   activated_date, fadd1_con_id, fdob_con_id)
VALUES
  (90001, 'bday_anna', 'e10adc3949ba59abbe56e057f20f883e', 'bday.anna@test.local', 'Anna', 'Rivera', 2, 1,
   UNIX_TIMESTAMP(DATE_SUB(CURDATE(), INTERVAL 29 YEAR)),
   '1,3', 'English, Spanish', 1, 0, 0, 3, 'member', UNIX_TIMESTAMP(NOW()), UNIX_TIMESTAMP(NOW()), 28, 28),
  (90002, 'bday_david', 'e10adc3949ba59abbe56e057f20f883e', 'bday.david@test.local', 'David', 'Chen', 1, 1,
   UNIX_TIMESTAMP(DATE_SUB(CURDATE(), INTERVAL 34 YEAR)),
   '2', 'English, Mandarin', 1, 0, 0, 3, 'member', UNIX_TIMESTAMP(NOW()), UNIX_TIMESTAMP(NOW()), 231, 44),
  (90003, 'bday_priya', 'e10adc3949ba59abbe56e057f20f883e', 'bday.priya@test.local', 'Priya', 'Nair', 2, 1,
   UNIX_TIMESTAMP(DATE_SUB(CURDATE(), INTERVAL 26 YEAR)),
   '1', 'English, Tamil, Hindi', 1, 0, 0, 3, 'member', UNIX_TIMESTAMP(NOW()), UNIX_TIMESTAMP(NOW()), 102, 102),
  (90004, 'bday_marco', 'e10adc3949ba59abbe56e057f20f883e', 'bday.marco@test.local', 'Marco', 'Rossi', 1, 4,
   UNIX_TIMESTAMP(DATE_SUB(CURDATE(), INTERVAL 41 YEAR)),
   '', 'Italian, English', 1, 0, 0, 3, 'member', UNIX_TIMESTAMP(NOW()), UNIX_TIMESTAMP(NOW()), 106, 106),
  (90005, 'bday_sara', 'e10adc3949ba59abbe56e057f20f883e', 'bday.sara@test.local', 'Sara', 'Ahmed', 2, 1,
   UNIX_TIMESTAMP(DATE_SUB(CURDATE(), INTERVAL 22 YEAR)),
   '3', 'Arabic, English', 1, 0, 0, 3, 'member', UNIX_TIMESTAMP(NOW()), UNIX_TIMESTAMP(NOW()), 66, 66),
  (90006, 'bday_tomo', 'e10adc3949ba59abbe56e057f20f883e', 'bday.tomo@test.local', 'Tomo', 'Tanaka', 1, 1,
   UNIX_TIMESTAMP(DATE_SUB(CURDATE(), INTERVAL 31 YEAR)),
   '1,2', 'Japanese, English', 1, 0, 0, 3, 'member', UNIX_TIMESTAMP(NOW()), UNIX_TIMESTAMP(NOW()), 110, 110),

  -- Negative cases: must NOT appear in /users/birthdays.
  (90007, 'bday_tomorrow', 'e10adc3949ba59abbe56e057f20f883e', 'bday.tomorrow@test.local', 'Tomorrow', 'Test', 1, 1,
   UNIX_TIMESTAMP(DATE_SUB(DATE_ADD(CURDATE(), INTERVAL 1 DAY), INTERVAL 30 YEAR)),
   '', '', 1, 0, 0, 3, 'member', UNIX_TIMESTAMP(NOW()), UNIX_TIMESTAMP(NOW()), 231, 231),
  (90008, 'bday_inactive', 'e10adc3949ba59abbe56e057f20f883e', 'bday.inactive@test.local', 'Inactive', 'Test', 2, 1,
   UNIX_TIMESTAMP(DATE_SUB(CURDATE(), INTERVAL 30 YEAR)),
   '', '', 0, 0, 0, 3, 'member', UNIX_TIMESTAMP(NOW()), UNIX_TIMESTAMP(NOW()), 231, 231),
  (90009, 'bday_suspended', 'e10adc3949ba59abbe56e057f20f883e', 'bday.suspended@test.local', 'Suspended', 'Test', 1, 1,
   UNIX_TIMESTAMP(DATE_SUB(CURDATE(), INTERVAL 30 YEAR)),
   '', '', 1, 0, 1, 3, 'member', UNIX_TIMESTAMP(NOW()), UNIX_TIMESTAMP(NOW()), 231, 231),
  (90010, 'bday_deleted', 'e10adc3949ba59abbe56e057f20f883e', 'bday.deleted@test.local', 'Deleted', 'Test', 1, 1,
   UNIX_TIMESTAMP(DATE_SUB(CURDATE(), INTERVAL 30 YEAR)),
   '', '', 1, 1, 0, 3, 'member', UNIX_TIMESTAMP(NOW()), UNIX_TIMESTAMP(NOW()), 231, 231);
