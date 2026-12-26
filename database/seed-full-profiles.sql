-- Test seed: 10 fully-filled member profiles (dev only — do NOT run on prod).
-- Every profile-detail field is populated: personal details, traits, languages,
-- country of birth, nationalities, primary + secondary locations (with state,
-- city, zip and IANA timezone), interests, visited / currently-visiting /
-- planning-to-visit countries, profile photo and cover image.
-- bg_music intentionally left empty (requested). video left empty (not needed).
--
-- Idempotent: fixed use_id 90101–90110 and child-table deletes up front.
-- Photos: randomuser.me portraits; covers: picsum.photos seeds (public CDNs).
--
-- Zodiac check (derived, never stored): dob 1994-03-12 → Pisces/Dog,
--   1988-11-05 → Scorpio/Dragon, 1996-07-21 → Cancer/Rat, etc.

DELETE FROM `user_country_visited` WHERE fuse_id BETWEEN 90101 AND 90110;
DELETE FROM `user_visiting_country` WHERE fuse_id BETWEEN 90101 AND 90110;
DELETE FROM `user_planning_countries` WHERE fuse_id BETWEEN 90101 AND 90110;
DELETE FROM `user_interests` WHERE user_id BETWEEN 90101 AND 90110;
DELETE FROM `user` WHERE use_id BETWEEN 90101 AND 90110;

INSERT INTO `user`
  (use_id, username, password, email, fname, lname, sex, marital_status, dob,
   `other`, looking_to_meet, write_something, about, languages,
   img, bg_music, video, online, active, isdel, suspend, roles, role,
   registered, activated_date,
   fadd1_zip_id, fadd2_zip_id,
   fadd1_con_id, fadd1_sta_id, fadd1_cit_id, fadd1_tmz_id,
   fadd2_con_id, fadd2_sta_id, fadd2_cit_id, fadd2_tmz_id,
   fdob_con_id, frac_id, reli_id, other_religion, fhei_id, fedu_id,
   profile_img, fdob_nationality_id)
VALUES
  -- 1. Anna Rivera — Pisces / Dog
  (90101, 'anna_rivera', 'e10adc3949ba59abbe56e057f20f883e', 'anna.rivera@test.local',
   'Anna', 'Rivera', 2, 4, UNIX_TIMESTAMP('1994-03-12'),
   '1,4', 'Man',
   '<p>Adventure seeker and coffee lover — show me your city!</p>',
   '<p>Travel photographer based in Oregon. I have visited 20+ countries and love learning local recipes. Looking for hosts and travel buddies.</p>',
   'English, Spanish, Portuguese',
   'https://picsum.photos/seed/wtanna/1200/400', '', '', 0, 1, 0, 0, 3, 'member',
   UNIX_TIMESTAMP(NOW()), UNIX_TIMESTAMP(NOW()),
   '97005', 'M5V 1J1',
   231, 4162, 'Beaverton', 'America/Los_Angeles',
   39, 0, 'Toronto', 'America/Toronto',
   231, 4, 2, '', 13, 6,
   'https://randomuser.me/api/portraits/women/44.jpg', '31,231'),

  -- 2. David Chen — Scorpio / Dragon
  (90102, 'david_chen', 'e10adc3949ba59abbe56e057f20f883e', 'david.chen@test.local',
   'David', 'Chen', 1, 1, UNIX_TIMESTAMP('1988-11-05'),
   '2', 'Woman',
   '<p>Software engineer who works remotely from everywhere.</p>',
   '<p>Digital nomad for 6 years. I can show you around Toronto and teach you Mandarin or how to cook Sichuan food.</p>',
   'English, Mandarin, Cantonese',
   'https://picsum.photos/seed/wtdavid/1200/400', '', '', 0, 1, 0, 0, 3, 'member',
   UNIX_TIMESTAMP(NOW()), UNIX_TIMESTAMP(NOW()),
   'M5V 1J1', '10001',
   39, 0, 'Toronto', 'America/Toronto',
   231, 4174, 'New York', 'America/New_York',
   45, 2, 6, '', 16, 7,
   'https://randomuser.me/api/portraits/men/32.jpg', '45,39'),

  -- 3. Priya Nair — Cancer / Rat
  (90103, 'priya_nair', 'e10adc3949ba59abbe56e057f20f883e', 'priya.nair@test.local',
   'Priya', 'Nair', 2, 1, UNIX_TIMESTAMP('1996-07-21'),
   '1,2', 'Man',
   '<p>Doctor by day, Bharatanatyam dancer by night.</p>',
   '<p>From New Delhi, now doing my residency in the US. Vegetarian food tours are my specialty — ask me anything about India!</p>',
   'English, Tamil, Hindi, Malayalam',
   'https://picsum.photos/seed/wtpriya/1200/400', '', '', 0, 1, 0, 0, 3, 'member',
   UNIX_TIMESTAMP(NOW()), UNIX_TIMESTAMP(NOW()),
   '110001', '94103',
   102, 4350, 'New Delhi', 'Asia/Kolkata',
   231, 0, 'San Francisco', 'America/Los_Angeles',
   102, 2, 3, '', 3, 7,
   'https://randomuser.me/api/portraits/women/68.jpg', '102'),

  -- 4. Marco Rossi — Aquarius / Ox
  (90104, 'marco_rossi', 'e10adc3949ba59abbe56e057f20f883e', 'marco.rossi@test.local',
   'Marco', 'Rossi', 1, 5, UNIX_TIMESTAMP('1985-01-30'),
   '3', 'Man or Woman',
   '<p>Chef and tour guide — food is the best way to know a country.</p>',
   '<p>Professional tour guide in Dublin for 10 years. Happy to plan your itinerary, take you to the best restaurants, or just practice Italian with you.</p>',
   'Italian, English, French',
   'https://picsum.photos/seed/wtmarco/1200/400', '', '', 0, 1, 0, 0, 3, 'member',
   UNIX_TIMESTAMP(NOW()), UNIX_TIMESTAMP(NOW()),
   'D02', '75001',
   106, 0, 'Dublin', 'Europe/Dublin',
   75, 0, 'Paris', 'Europe/Paris',
   106, 3, 2, '', 17, 4,
   'https://randomuser.me/api/portraits/men/85.jpg', '106,75'),

  -- 5. Sara Ahmed — Virgo / Rabbit
  (90105, 'sara_ahmed', 'e10adc3949ba59abbe56e057f20f883e', 'sara.ahmed@test.local',
   'Sara', 'Ahmed', 2, 2, UNIX_TIMESTAMP('1999-09-14'),
   '4', 'Man',
   '<p>Architecture student sketching every city she visits.</p>',
   '<p>Studying in London, originally from Karachi. I love museums, rooftop cafés, and making friends from every continent.</p>',
   'English, Urdu, Arabic',
   'https://picsum.photos/seed/wtsara/1200/400', '', '', 0, 1, 0, 0, 3, 'member',
   UNIX_TIMESTAMP(NOW()), UNIX_TIMESTAMP(NOW()),
   'E1 6AN', '75500',
   230, 0, 'London', 'Europe/London',
   167, 0, 'Karachi', 'Asia/Karachi',
   167, 7, 4, '', 2, 5,
   'https://randomuser.me/api/portraits/women/90.jpg', '167'),

  -- 6. Tomo Tanaka — Taurus / Monkey
  (90106, 'tomo_tanaka', 'e10adc3949ba59abbe56e057f20f883e', 'tomo.tanaka@test.local',
   'Tomo', 'Tanaka', 1, 4, UNIX_TIMESTAMP('1992-05-08'),
   '1,3', 'Woman',
   '<p>Tokyo local — ramen tours, karaoke nights, hidden temples.</p>',
   '<p>Born and raised in Tokyo. Licensed guide; I host travelers every month and can teach you Japanese calligraphy.</p>',
   'Japanese, English',
   'https://picsum.photos/seed/wttomo/1200/400', '', '', 0, 1, 0, 0, 3, 'member',
   UNIX_TIMESTAMP(NOW()), UNIX_TIMESTAMP(NOW()),
   '150-0001', '90045',
   110, 1376, 'Shibuya', 'Asia/Tokyo',
   231, 0, 'Los Angeles', 'America/Los_Angeles',
   110, 2, 1, '', 12, 6,
   'https://randomuser.me/api/portraits/men/11.jpg', '110'),

  -- 7. Elena Silva — Capricorn / Horse
  (90107, 'elena_silva', 'e10adc3949ba59abbe56e057f20f883e', 'elena.silva@test.local',
   'Elena', 'Silva', 2, 7, UNIX_TIMESTAMP('1990-12-25'),
   '1', 'Man',
   '<p>Samba teacher, beach volleyball player, eternal optimist.</p>',
   '<p>From São Paulo — I split my year between Brazil and the US. I can teach you Portuguese, forró dancing, and the best churrasco recipe.</p>',
   'Portuguese, English, Spanish',
   'https://picsum.photos/seed/wtelena/1200/400', '', '', 0, 1, 0, 0, 3, 'member',
   UNIX_TIMESTAMP(NOW()), UNIX_TIMESTAMP(NOW()),
   '01310-100', '33101',
   31, 0, 'São Paulo', 'America/Sao_Paulo',
   231, 0, 'Miami', 'America/New_York',
   31, 4, 2, '', 11, 3,
   'https://randomuser.me/api/portraits/women/26.jpg', '31'),

  -- 8. Sokha Meas — Leo / Rooster
  (90108, 'sokha_meas', 'e10adc3949ba59abbe56e057f20f883e', 'sokha.meas@test.local',
   'Sokha', 'Meas', 2, 1, UNIX_TIMESTAMP('1993-08-19'),
   '3,4', 'Man',
   '<p>Mom of two, Khmer cooking expert, temple explorer.</p>',
   '<p>Phnom Penh native. I run a small guesthouse and love taking guests to Angkor Wat at sunrise — best experience of your life!</p>',
   'Khmer, English, Thai',
   'https://picsum.photos/seed/wtsokha/1200/400', '', '', 0, 1, 0, 0, 3, 'member',
   UNIX_TIMESTAMP(NOW()), UNIX_TIMESTAMP(NOW()),
   '12000', '10100',
   37, 436, 'Phnom Penh', 'Asia/Phnom_Penh',
   216, 2637, 'Bangkok', 'Asia/Bangkok',
   37, 2, 1, '', 1, 1,
   'https://randomuser.me/api/portraits/women/79.jpg', '37'),

  -- 9. Amara Osei — Gemini / Ox
  (90109, 'amara_osei', 'e10adc3949ba59abbe56e057f20f883e', 'amara.osei@test.local',
   'Amara', 'Osei', 2, 1, UNIX_TIMESTAMP('1997-06-03'),
   '1,3', 'Man or Woman',
   '<p>Journalist collecting stories from every corner of the map.</p>',
   '<p>Accra-born, Sydney-based. I write about travel and culture — locals who show me their neighborhoods always end up in my articles.</p>',
   'English, Twi, French',
   'https://picsum.photos/seed/wtamara/1200/400', '', '', 0, 1, 0, 0, 3, 'member',
   UNIX_TIMESTAMP(NOW()), UNIX_TIMESTAMP(NOW()),
   'GA-184', '2000',
   83, 0, 'Accra', 'Africa/Accra',
   14, 0, 'Sydney', 'Australia/Sydney',
   83, 1, 2, '', 13, 6,
   'https://randomuser.me/api/portraits/women/21.jpg', '83,14'),

  -- 10. Jack Miller — Aries / Pig
  (90110, 'jack_miller', 'e10adc3949ba59abbe56e057f20f883e', 'jack.miller@test.local',
   'Jack', 'Miller', 1, 8, UNIX_TIMESTAMP('1983-04-11'),
   '1', 'Woman',
   '<p>Retired pilot — I have seen 60 countries and counting.</p>',
   '<p>After 30 years of flying I retired in Seattle. Now I travel slowly: rail journeys, long hikes, and good conversations over local beer.</p>',
   'English, German',
   'https://picsum.photos/seed/wtjack/1200/400', '', '', 0, 1, 0, 0, 3, 'member',
   UNIX_TIMESTAMP(NOW()), UNIX_TIMESTAMP(NOW()),
   '98101', 'SW1A',
   231, 4174, 'Seattle', 'America/Los_Angeles',
   230, 0, 'London', 'Europe/London',
   231, 6, 7, 'Spiritual but not religious', 18, 5,
   'https://randomuser.me/api/portraits/men/52.jpg', '231,230');

-- Visited countries (country row fsta_id=0, plus state rows where available).
INSERT INTO `user_country_visited` (`fuse_id`, `fcon_id`, `fsta_id`) VALUES
  (90101, 231, 0), (90101, 231, 4162), (90101, 110, 0), (90101, 110, 1376), (90101, 39, 0),
  (90102, 39, 0), (90102, 45, 0), (90102, 110, 0), (90102, 110, 1376),
  (90103, 102, 0), (90103, 102, 4350), (90103, 230, 0), (90103, 216, 0), (90103, 216, 2637),
  (90104, 106, 0), (90104, 75, 0), (90104, 230, 0), (90104, 237, 0),
  (90105, 230, 0), (90105, 167, 0), (90105, 75, 0),
  (90106, 110, 0), (90106, 110, 1376), (90106, 231, 0), (90106, 231, 4174), (90106, 45, 0),
  (90107, 31, 0), (90107, 231, 0), (90107, 236, 0), (90107, 202, 0),
  (90108, 37, 0), (90108, 37, 436), (90108, 216, 0), (90108, 216, 2637), (90108, 237, 0),
  (90109, 83, 0), (90109, 14, 0), (90109, 202, 0), (90109, 230, 0),
  (90110, 231, 0), (90110, 231, 4174), (90110, 230, 0), (90110, 75, 0), (90110, 110, 0);

-- Currently visiting (one country each, fcon1 only).
INSERT INTO `user_visiting_country` (`vc_id`, `fuse_id`, `fcon1_id`, `fcon2_id`) VALUES
  (90101, 90101, 39, 0),
  (90102, 90102, 110, 0),
  (90103, 90103, 231, 0),
  (90104, 90104, 75, 0),
  (90105, 90105, 230, 0),
  (90106, 90106, 216, 0),
  (90107, 90107, 231, 0),
  (90108, 90108, 216, 0),
  (90109, 90109, 14, 0),
  (90110, 90110, 230, 0);

-- Planning to visit (up to 2 each).
INSERT INTO `user_planning_countries` (`fuse_id`, `fcon_id`, `position`) VALUES
  (90101, 216, 0), (90101, 237, 0),
  (90102, 102, 0), (90102, 216, 0),
  (90103, 110, 0),
  (90104, 31, 0), (90104, 237, 0),
  (90105, 102, 0), (90105, 110, 0),
  (90106, 102, 0), (90106, 37, 0),
  (90107, 106, 0), (90107, 230, 0),
  (90108, 102, 0), (90108, 110, 0),
  (90109, 31, 0), (90109, 236, 0),
  (90110, 14, 0), (90110, 202, 0);

-- Free-text interests (normalized = lowercased single-spaced).
INSERT INTO `user_interests` (`user_id`, `interest`, `normalized`) VALUES
  (90101, 'I want to learn Spanish cooking', 'i want to learn spanish cooking'),
  (90101, 'Hiking and landscape photography', 'hiking and landscape photography'),
  (90101, 'I like salsa dancing', 'i like salsa dancing'),
  (90102, 'I want to learn Japanese', 'i want to learn japanese'),
  (90102, 'Street food tours', 'street food tours'),
  (90102, 'I can teach Mandarin', 'i can teach mandarin'),
  (90103, 'I want to learn French', 'i want to learn french'),
  (90103, 'Classical dance', 'classical dance'),
  (90103, 'Vegetarian cooking', 'vegetarian cooking'),
  (90104, 'I can teach Italian cooking', 'i can teach italian cooking'),
  (90104, 'Wine tasting tours', 'wine tasting tours'),
  (90104, 'I want to learn Portuguese', 'i want to learn portuguese'),
  (90105, 'Architecture photography', 'architecture photography'),
  (90105, 'I want to learn Korean', 'i want to learn korean'),
  (90105, 'Museum hopping', 'museum hopping'),
  (90106, 'I can teach Japanese calligraphy', 'i can teach japanese calligraphy'),
  (90106, 'Ramen tours', 'ramen tours'),
  (90106, 'I want to learn surfing', 'i want to learn surfing'),
  (90107, 'I can teach Portuguese', 'i can teach portuguese'),
  (90107, 'Beach volleyball', 'beach volleyball'),
  (90107, 'I want to learn tango', 'i want to learn tango'),
  (90108, 'Khmer cooking classes', 'khmer cooking classes'),
  (90108, 'I want to learn French', 'i want to learn french'),
  (90108, 'Temple photography', 'temple photography'),
  (90109, 'I can teach Twi language', 'i can teach twi language'),
  (90109, 'Travel journalism', 'travel journalism'),
  (90109, 'I want to learn Spanish', 'i want to learn spanish'),
  (90110, 'Rail journeys', 'rail journeys'),
  (90110, 'I can teach navigation basics', 'i can teach navigation basics'),
  (90110, 'Long-distance hiking', 'long-distance hiking');
