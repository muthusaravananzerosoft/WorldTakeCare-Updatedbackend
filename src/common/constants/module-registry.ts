/**
 * Catalogue of backend modules derived from the legacy WorldTaker PHP analysis
 * (see documentation/migration-mapping.md). Each entry records which legacy PHP
 * files and database tables the module replaces, so nothing is lost in migration.
 *
 * `status`:
 *  - implemented: endpoints live in this codebase
 *  - planned:     folder + README exist; endpoints not yet built
 */
export type ModuleStatus = 'implemented' | 'planned';

export interface ModuleDefinition {
  /** Feature name and Swagger tag. */
  name: string;
  /** Mount path relative to /api/v1. */
  basePath: string;
  status: ModuleStatus;
  summary: string;
  legacyFiles: readonly string[];
  legacyTables: readonly string[];
}

export const MODULES = [
  {
    name: 'health',
    basePath: '/health',
    status: 'implemented',
    summary: 'Service liveness/readiness check (new; no legacy equivalent).',
    legacyFiles: [],
    legacyTables: [],
  },
  {
    name: 'auth',
    basePath: '/auth',
    status: 'implemented',
    summary:
      'Registration, email activation, login/logout, password reset, social sign-in. POST /auth/social verifies the Google id_token server-side and finds/links/creates the account on user_social_login + user.provider_id. GET/POST /auth/oauth/{microsoft|apple|twitter}/start|callback implement the server-side redirect flow (signed state cookie + PKCE for X) and 302 the browser back to the frontend with the token pair.',
    legacyFiles: [
      'login-account.php',
      'logout.php',
      'register-new-account.php',
      'homeregister_submit.php',
      'check_reg.php',
      'account-activation.php',
      'forgot-mpassword.php',
      'mpassword-recover.php',
      'user-check/email-register-duplicate.php',
      'social-login.php',
      'social-login-config.php',
      'apple-login.php',
      'microsoft-login.php',
      'login-from-social-media.php',
      'facebook-php-sdk/*',
    ],
    legacyTables: ['user', 'user_tmp', 'user_activation', 'password_request', 'user_social_login'],
  },
  {
    name: 'users',
    basePath: '/users',
    status: 'implemented',
    summary:
      'Own account settings (email + password via /auth/change-password) and the full member profile — personal details, primary/secondary locations, visited countries, currently-visiting country, planning-to-visit countries — under GET/PUT /users/me/profile. The same PUT also handles the profile photo (user.profile_img) and cover image (user.img) via multipart fields or remove* flags. Profile media gallery (photos + videos shown on the public profile page) lives under /users/me/media (own) and /users/{id}/media (public). Public GET /users/newest serves the homepage recent-members list, GET /users/birthdays serves the todays-birthdays list (Feb-29 folded into Mar-1 on non-leap years; authed callers whose own birthday is today also get the "shared" celebrating-with-you list and zodiac signs per card), and public GET /users/{id} serves the single member profile page (members only, private fields omitted).',
    legacyFiles: [
      'user-save.php?q=account|profile|location',
      'include/user-account.php',
      'include/user-profile.php',
      'include/user-location.php',
      'include/user-visited_country.php',
      'include/user-visiting_country.php',
      'user-check/user-account.php',
      'user-check/visited_country.php',
      'user-check/visiting_country.php',
      'user-check/username-duplicate.php',
      'user-check/old_password-check.php',
    ],
    legacyTables: [
      'user',
      'user_tmp',
      'user_country_visited',
      'user_visiting_country',
      'race',
      'height',
      'education_level',
      'countries',
      'country_states',
    ],
  },
  {
    name: 'profiles',
    basePath: '/profiles',
    status: 'planned',
    summary:
      'Public member profile pages (view another member by id/username). Self-service profile editing lives under /users/me/profile.',
    legacyFiles: [
      'users.php',
      'include/user-home.php',
      'php/php.inc.php#get_member_profile',
    ],
    legacyTables: [
      'user',
      'race',
      'height',
      'education_level',
      'general',
      'countries',
      'country_states',
      'country_state_cities',
      'timezones',
    ],
  },
  {
    name: 'media',
    basePath: '/media',
    status: 'planned',
    summary:
      'Profile photo gallery (up to 14), avatar and profile image selection, YouTube video ids, background music (MP3) upload.',
    legacyFiles: [
      'user-check/photo.php',
      'include/user-photo.php',
      'include/user-video.php',
      'user-check/background.php',
      'user-check/user-background.php',
      'include/user-background.php',
      'php/php.inc.php#get_member_image',
    ],
    legacyTables: ['user_photo', 'user'],
  },
  {
    name: 'discovery',
    basePath: '/discovery',
    status: 'implemented',
    summary:
      'Public member discovery listing with keyword (member name or interest phrases — every 2+ char word must appear in the member\'s interests), age, gender, location, language and profile-preference filters, stable sorting and pagination. GET /discovery/members/matches returns only interest-matched members; GET /discovery/members/matched-all lists every eligible member with matchPercentage 0–100, highest first, and accepts the same discovery filters (sort orders equal-score members). Both compare free-text user_interests only (teach/learn intent boosts TEACHING_MATCH); legacy trait chips do not participate. Other legacy discovery lists remain planned; homepage newest members remains GET /users/newest.',
    legacyFiles: [
      'search.php',
      'search-check.php',
      'include/zipcode.class.php',
      'php/php.inc.php#get_online_members',
      'view/front_new_members.php',
      'view/front_member_birthdays.php',
      'view/member_by_con.php',
      'user-friends-bday.php',
    ],
    legacyTables: [
      'user',
      'zip_code',
      'countries',
      'country_states',
      'user_country_visited',
      'online_users',
    ],
  },
  {
    name: 'likes',
    basePath: '/likes',
    status: 'planned',
    summary: 'One-directional profile likes; liked member is notified by email.',
    legacyFiles: ['ajax/user-like.php'],
    legacyTables: ['user_like'],
  },
  {
    name: 'favorites',
    basePath: '/favorites',
    status: 'implemented',
    summary:
      'Private bookmark list of members and guides: list, add, remove, per-target status; ' +
      'isFavorite flags on member discovery, member detail and guide cards.',
    legacyFiles: ['ajax/user-favorite.php', 'favorites.php'],
    legacyTables: ['favorites'],
  },
  {
    name: 'friends',
    basePath: '/friends',
    status: 'implemented',
    summary:
      'Friend requests between any two active members/guides (send, accept, decline, cancel; reverse request auto-accepts; 24h re-send cooldown after a decline), private friend list with live online status, unfriend (both sides), status/mutual count per user, badge counts and seen flag. Realtime friend:* events over Socket.io. Friendships open chat, calls and presence like an accepted guide connection; a block removes the friendship. Tables friendships + friend_requests; legacy friend_request + user.friends CSV copied by npm run friends:migrate-legacy.',
    legacyFiles: [
      'add-friend.php',
      'accept-friend.php',
      'friends.php',
      'friends-requests.php',
      'view/get-friends-request.php',
      'view/get-online-friends.php',
      'php/php.inc.php#get_friends|get_online_friends',
    ],
    legacyTables: ['friend_request', 'user.friends (CSV column)'],
  },
  {
    name: 'messages',
    basePath: '/messages',
    status: 'planned',
    summary:
      'Asynchronous private messages (subject + body) with per-side read/delete flags; inbox and threads.',
    legacyFiles: ['message.php', 'common/message.php', 'user-check/message.php'],
    legacyTables: ['email'],
  },
  {
    name: 'chat',
    basePath: '/chat',
    status: 'implemented',
    summary:
      'Real-time 1:1 chat between connected members over Socket.io (src/realtime): conversations, cursor-paged history, delivered/read receipts, typing, delete-for-me, unread counts, blocks. Merges legacy chat + private messages into one conversation model.',
    legacyFiles: ['chat.php', 'ajax/chat-script_page.php', 'js/chat-functions.js'],
    legacyTables: ['chat', 'smilies'],
  },
  {
    name: 'video-calls',
    basePath: '/calls',
    status: 'implemented',
    summary:
      'One-to-one WebRTC audio/video calls: Socket.io signaling (invite/ring/accept/reject/cancel/end/busy/timeout + SDP/ICE relay), ICE server config (STUN + optional TURN), call logs and history. Replaces VideoSDK.live.',
    legacyFiles: [
      'video_chat.php',
      'video-call.php (incoming call list)',
      'common/video_chat.php',
      'notify.php',
      'polling.php',
      'update_status.php',
      'check_meeting_status.php',
      'notify_leave.php',
      'cancel_meeting.php',
      'webcam/start-chat.php (legacy Flash)',
      'ajax/updateStratus.php (legacy Flash)',
      'php/signaling.php (unused WebRTC prototype)',
    ],
    legacyTables: ['video_chat', 'chat (msg=webcam rows)'],
  },
  {
    name: 'presence',
    basePath: '/presence',
    status: 'implemented',
    summary:
      'Online/offline from open Socket.io connections + persisted last seen; visible only to connected members.',
    legacyFiles: ['php/php.inc.php#online_user_check', 'php/php.inc.php#get_online_users'],
    legacyTables: ['online_users'],
  },
  {
    name: 'notifications',
    basePath: '/notifications',
    status: 'implemented',
    summary:
      'In-app bell feed persisted in `notifications`. Friend requests/accept/decline and new messages write a row; Socket.io `notification:new` is the live push. GET /notifications, GET /unread-count, POST /:id/read, POST /read-all. Mobile push is out of scope.',
    legacyFiles: ['header.inc.php', 'mailer.php', 'cron.php', 'user-bday-card.php'],
    legacyTables: ['email', 'video_chat', 'friend_request', 'notifications'],
  },
  {
    name: 'travel',
    basePath: '/travel',
    status: 'planned',
    summary: 'Countries/states a member has visited and up to two countries they plan to visit.',
    legacyFiles: [
      'user-check/visited_country.php',
      'user-check/visiting_country.php',
      'include/user-visited_country.php',
      'include/user-visiting_country.php',
    ],
    legacyTables: ['user_country_visited', 'user_visiting_country'],
  },
  {
    name: 'posts',
    basePath: '/posts',
    status: 'implemented',
    summary:
      'Stories + statuses with public/friends/private visibility, one uploaded image or video (shared /image endpoint plus dedicated /photo and /video endpoints), likes, saves, reports and one-level comment replies. Owner-or-admin edit/delete; auto reading-time. Admin Posts API: POST /admin/posts reuses the same contract/media pipeline and marks rows source=\'admin\'; GET /posts?source= filters the feed (app/admin/legacy), GET /admin/posts lists posts by all admin accounts.',
    legacyFiles: ['user-posts1.php', 'user-posts-add.php', 'user-posts-details.php'],
    legacyTables: ['user_posts', 'user_posts_comments', 'posts', 'post_comments'],
  },
  {
    name: 'blog',
    basePath: '/blog',
    status: 'planned',
    summary: 'Admin-authored blog posts with member comments.',
    legacyFiles: ['blog.php', 'wt/blog_post.php', 'wt/comments.php'],
    legacyTables: ['blog', 'blog_comments'],
  },
  {
    name: 'content',
    basePath: '/content',
    status: 'implemented',
    summary:
      'Admin-managed CMS pages (About Us, Terms of Use, Privacy Policy, ...) in content_pages. ' +
      'Public GET /content/pages (published list) and GET /content/pages/{slug} (page + sanitized HTML body). ' +
      'Admin CRUD + publish/unpublish under /admin/content/pages (legacy /wt/node.php). ' +
      'Menus/world-clock widgets remain legacy.',
    legacyFiles: [
      'index.php',
      'page.tpl.php',
      'node.tpl.php',
      'about-us.php',
      'terms-of-use.php',
      'privacy-policy.php',
      'php/php.inc.php#url_alias',
      'wt/node.php',
      'wt/include/node.php',
      'wt/common/save.php',
      'wt/common/more_action.php',
      'wt/page.php',
      'wt/menu.php',
      'wt/url_alias.php',
    ],
    legacyTables: ['node', 'node_type', 'page', 'menu', 'url_alias', 'worldclock', 'content_pages'],
  },
  {
    name: 'contact',
    basePath: '/contact',
    status: 'implemented',
    summary:
      'Public contact form — POST /contact stores the message (contact_messages, admin inbox) ' +
      'and emails it to CONTACT_TO (replyTo = visitor email). Honeypot + 5/15min rate limit for spam.',
    legacyFiles: ['contact-by-message.php', 'about-us.php', 'wt/contact.php'],
    legacyTables: ['contact', 'contact_messages'],
  },
  {
    name: 'connections',
    basePath: '/connections',
    status: 'implemented',
    summary:
      'Member–Guide connection requests — send (both directions), accept/decline, list with filters. An accepted connection is the gate for future chat.',
    legacyFiles: [],
    legacyTables: ['connections'],
  },
  {
    name: 'guides',
    basePath: '/guides',
    status: 'implemented',
    summary:
      'Guide self-service profile — view/upsert own profile (headline, areas, languages, rates, preferences), cover photo upload. verification/profile status backend-managed.',
    legacyFiles: [],
    legacyTables: ['guide_profiles'],
  },
  {
    name: 'guide-bookings',
    basePath: '/guide-bookings',
    status: 'implemented',
    summary:
      'Member → guide booking requests for a date range; guides accept or decline, members can cancel. Includes party-safe list/detail endpoints.',
    legacyFiles: [],
    legacyTables: ['guide_bookings'],
  },
  {
    name: 'guide-reviews',
    basePath: '/guide-reviews',
    status: 'implemented',
    summary:
      'Booking-qualified member reviews for guides. Public guide review lists, author-owned update/delete, and aggregate guide ratings.',
    legacyFiles: [],
    legacyTables: ['guide_reviews'],
  },
  {
    name: 'reference-data',
    basePath: '/reference',
    status: 'implemented',
    summary:
      'Read-only lookups for profile/registration forms: countries, states by country, race, height, education, religion, marital status, sex, lifestyle trait presets (custom labels also accepted) and looking-to-meet options.',
    legacyFiles: [
      'get_states.php',
      'get_cities.php',
      'timezoneset.php',
      'php/php.inc.php#get_countries*',
    ],
    legacyTables: [
      'countries',
      'country_states',
      'country_state_cities',
      'zip_code',
      'timezones',
      'race',
      'height',
      'education_level',
      'general',
    ],
  },
  {
    name: 'admin',
    basePath: '/admin',
    status: 'implemented',
    summary:
      'Back-office API (legacy /wt/): dashboard stats, member list/detail with suspend/delete/restore/activate/role-change, member-wise free-text interest moderation (list + per-interest delete), contact message inbox, post report queue resolution, admin post/comment removal, bulk mail (GET /admin/emails picker + POST /admin/mail), trait management (/admin/traits CRUD feeding GET /reference/options), and site settings (/admin/site-settings — sticky intro video upload + worldclock embed, legacy wt/clock.php). Audit log on every member action. CMS/blog/lookups remain legacy.',
    legacyFiles: [
      'wt/*.php',
      'wt/common/more_action.php',
      'wt/common/save.php',
      'wt/include/*.php',
    ],
    legacyTables: ['user', 'contact_messages', 'admin_audit_log', 'post_reports'],
  },
] as const satisfies readonly ModuleDefinition[];

export type ModuleName = (typeof MODULES)[number]['name'];
