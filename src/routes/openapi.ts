import { appConfig } from '../config/app.config.js';
import { ERROR_CODES } from '../common/constants/error-codes.constants.js';
import { MODULES } from '../common/constants/module-registry.js';

const meta = {
  type: 'object',
  required: ['requestId', 'timestamp'],
  properties: {
    requestId: { type: 'string', example: '1b7f0c8e-6a4e-4e7b-9d0a-3c8c1f9f2a11' },
    timestamp: { type: 'string', format: 'date-time' },
  },
} as const;

/** OpenAPI 3.1 document. Each implemented module adds its paths here. */
export const openApiDocument = {
  openapi: '3.1.0',
  info: {
    title: appConfig.name,
    version: appConfig.version,
    description:
      'REST API for WorldTaker (successor of the WorldTaker PHP application). ' +
      'All endpoints are versioned under `/api/v1` and return the standard envelope ' +
      '`{ success, data | error, meta }`.',
  },
  servers: [{ url: appConfig.apiPrefix, description: 'Current API version' }],
  tags: MODULES.map((module) => ({
    name: module.name,
    description: `${module.status === 'implemented' ? '' : '[planned] '}${module.summary}`,
  })),
  paths: {
    '/auth/register': {
      post: {
        tags: ['auth'],
        summary: 'Register a new account (pending until email activation)',
        operationId: 'register',
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/RegisterRequest' } },
          },
        },
        responses: {
          '201': { description: 'Account created — activation email sent' },
          '400': {
            description: 'Validation failed',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } },
            },
          },
          '409': {
            description: 'Email already registered',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } },
            },
          },
          '429': { description: 'Rate limited' },
        },
      },
    },
    '/auth/activate': {
      get: {
        tags: ['auth'],
        summary: 'Activate an account via the emailed token',
        operationId: 'activateAccount',
        parameters: [
          {
            name: 'token',
            in: 'query',
            required: true,
            schema: { type: 'string', minLength: 32 },
          },
        ],
        responses: {
          '200': {
            description:
              'Account activated — returns the token pair so the user is logged in immediately',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/AuthResponse' } },
            },
          },
          '400': { description: 'Invalid, used or expired token' },
        },
      },
    },
    '/auth/resend-activation': {
      post: {
        tags: ['auth'],
        summary: 'Resend the activation email (always 200 — no enumeration)',
        operationId: 'resendActivation',
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/EmailRequest' } },
          },
        },
        responses: {
          '200': { description: 'Sent if eligible' },
          '429': { description: 'Rate limited' },
        },
      },
    },
    '/auth/login': {
      post: {
        tags: ['auth'],
        summary: 'Log in with email + password',
        operationId: 'login',
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/LoginRequest' } },
          },
        },
        responses: {
          '200': {
            description: 'Token pair + public user',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/AuthResponse' } },
            },
          },
          '401': { description: 'Invalid credentials' },
          '403': { description: 'Account not activated / suspended' },
          '429': { description: 'Rate limited' },
        },
      },
    },
    '/auth/social': {
      post: {
        tags: ['auth'],
        summary:
          'Social sign-in — verify the provider-issued id token server-side, then find, link or create the account. Same response shape as /auth/login. Google only in phase 1.',
        operationId: 'socialLogin',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['provider', 'idToken'],
                properties: {
                  provider: { type: 'string', enum: ['google'] },
                  idToken: {
                    type: 'string',
                    description: 'Signed id_token from the provider (Google credential JWT)',
                  },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Token pair + public user (same shape as login)',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/AuthResponse' } },
            },
          },
          '400': { description: 'Validation failed or provider not enabled' },
          '401': { description: 'Invalid or unverified token' },
          '403': { description: 'Account suspended / deleted' },
          '429': { description: 'Rate limited' },
        },
      },
    },
    '/auth/oauth/{provider}/start': {
      get: {
        tags: ['auth'],
        summary:
          'Server-side OAuth step 1 — sets a signed 10-minute state cookie (nonce + PKCE verifier for X) and 302-redirects the browser to the provider consent screen. Browser-facing; responds with redirects, not JSON. New accounts are always members.',
        operationId: 'oauthStart',
        parameters: [
          {
            name: 'provider',
            in: 'path',
            required: true,
            schema: { type: 'string', enum: ['microsoft', 'apple', 'twitter'] },
          },
        ],
        responses: {
          '302': {
            description: 'Redirect to the provider consent URL (Set-Cookie: wt_oauth)',
            headers: {
              Location: { schema: { type: 'string' } },
              'Set-Cookie': { schema: { type: 'string' } },
            },
          },
          '400': { description: 'Unknown provider or provider not configured on this server' },
          '429': { description: 'Rate limited' },
        },
      },
    },
    '/auth/oauth/{provider}/callback': {
      get: {
        tags: ['auth'],
        summary:
          'Server-side OAuth step 2 — the provider redirects here with code+state. On success 302s to the frontend with accessToken/refreshToken in the URL hash; on failure 302s with #error=<code>. Used by Microsoft and X.',
        operationId: 'oauthCallback',
        parameters: [
          {
            name: 'provider',
            in: 'path',
            required: true,
            schema: { type: 'string', enum: ['microsoft', 'apple', 'twitter'] },
          },
          { name: 'code', in: 'query', schema: { type: 'string' } },
          { name: 'state', in: 'query', schema: { type: 'string' } },
          {
            name: 'error',
            in: 'query',
            schema: { type: 'string' },
            description: 'Present when the user cancels consent (e.g. access_denied)',
          },
        ],
        responses: {
          '302': {
            description:
              'Redirect to {OAUTH_FRONTEND_REDIRECT|WEB_APP_URL}/login — #accessToken=...&refreshToken=... on success, #error=<code> on failure',
            headers: { Location: { schema: { type: 'string' } } },
          },
          '400': { description: 'Unknown provider' },
        },
      },
      post: {
        tags: ['auth'],
        summary:
          'Apple-only variant — response_mode=form_post delivers code/state/user as form fields. Same 302 behavior as the GET callback. The `user` field (JSON) carries the name on first consent only.',
        operationId: 'oauthCallbackPost',
        parameters: [
          {
            name: 'provider',
            in: 'path',
            required: true,
            schema: { type: 'string', enum: ['microsoft', 'apple', 'twitter'] },
          },
        ],
        requestBody: {
          content: {
            'application/x-www-form-urlencoded': {
              schema: {
                type: 'object',
                properties: {
                  code: { type: 'string' },
                  state: { type: 'string' },
                  user: {
                    type: 'string',
                    description: 'Apple first-consent JSON: {"name":{"firstName","lastName"},"email"}',
                  },
                  error: { type: 'string' },
                },
              },
            },
          },
        },
        responses: {
          '302': {
            description: 'Same redirect contract as the GET callback',
            headers: { Location: { schema: { type: 'string' } } },
          },
          '400': { description: 'Unknown provider' },
        },
      },
    },
    '/auth/refresh': {
      post: {
        tags: ['auth'],
        summary: 'Rotate a refresh token for a new access token',
        operationId: 'refreshTokens',
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/RefreshRequest' } },
          },
        },
        responses: {
          '200': {
            description: 'New token pair',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/AuthResponse' } },
            },
          },
          '401': { description: 'Invalid, expired or reused refresh token' },
        },
      },
    },
    '/auth/logout': {
      post: {
        tags: ['auth'],
        summary: 'Revoke a refresh token',
        operationId: 'logout',
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/RefreshRequest' } },
          },
        },
        responses: { '200': { description: 'Logged out' } },
      },
    },
    '/auth/forgot-password': {
      post: {
        tags: ['auth'],
        summary: 'Request a password reset link (always 200 — no enumeration)',
        operationId: 'forgotPassword',
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/EmailRequest' } },
          },
        },
        responses: {
          '200': { description: 'Sent if the account exists' },
          '429': { description: 'Rate limited' },
        },
      },
    },
    '/auth/reset-password': {
      post: {
        tags: ['auth'],
        summary: 'Set a new password via the emailed token (revokes all sessions)',
        operationId: 'resetPassword',
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/ResetPasswordRequest' } },
          },
        },
        responses: {
          '200': { description: 'Password updated' },
          '400': { description: 'Invalid, used or expired token' },
        },
      },
    },
    '/auth/change-password': {
      post: {
        tags: ['auth'],
        summary:
          'Account save — change email and/or password (current + new + confirm). Other sessions are revoked; the response carries a fresh token pair so the caller stays logged in.',
        operationId: 'changePassword',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/ChangePasswordRequest' } },
          },
        },
        responses: {
          '200': {
            description: 'Password updated — includes a new token pair',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/AuthResponse' } },
            },
          },
          '400': { description: 'Wrong current password, weak new password or mismatch' },
          '401': { description: 'Missing or invalid access token' },
        },
      },
    },
    '/auth/me': {
      get: {
        tags: ['auth'],
        summary: 'Current user from the Bearer access token',
        operationId: 'getMe',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': { description: 'Public user profile' },
          '401': { description: 'Missing or invalid access token' },
        },
      },
    },
    '/users/me/profile': {
      get: {
        tags: ['users'],
        summary:
          'Own member profile — personal details, primary/secondary locations, visited countries, currently-visiting country and planning-to-visit countries with resolved names + computed age.',
        operationId: 'getMyProfile',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description: 'Complete member profile',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/ProfileResponse' } },
            },
          },
          '401': { description: 'Missing or invalid access token' },
          '404': { description: 'User not found' },
        },
      },
      put: {
        tags: ['users'],
        summary:
          'Save the member profile in one call (legacy account page) — text sections, profile photo, cover image and background music together. Send JSON for text-only updates; send multipart/form-data with a `profile` JSON field plus optional `profileImage`/`coverImage`/`backgroundMusic` files to change media. removeProfileImage/removeCoverImage/removeBackgroundMusic flags clear them.',
        operationId: 'updateMyProfile',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/UpdateProfileRequest' } },
            'multipart/form-data': {
              schema: {
                type: 'object',
                properties: {
                  profile: {
                    type: 'string',
                    description:
                      'UpdateProfileRequest JSON as a string; may be {} for image-only updates',
                  },
                  profileImage: {
                    type: 'string',
                    format: 'binary',
                    description: 'New profile photo (user.profile_img); JPG/PNG/WebP, max 15 MB',
                  },
                  coverImage: {
                    type: 'string',
                    format: 'binary',
                    description: 'New cover/avatar image (user.img); JPG/PNG/WebP, max 15 MB',
                  },
                  backgroundMusic: {
                    type: 'string',
                    format: 'binary',
                    description: 'New background music for the profile page (user.bg_music); MP3 only, max 10 MB',
                  },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Saved profile echoed back',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/ProfileResponse' } },
            },
          },
          '400': { description: 'Validation failed, unknown references or state↔country mismatch' },
          '401': { description: 'Missing or invalid access token' },
          '415': { description: 'An uploaded file is not a valid JPG/PNG/WebP image or MP3' },
        },
      },
    },
    '/users/me/media': {
      get: {
        tags: ['users'],
        summary:
          'Own profile media gallery — photos and videos uploaded from Edit Profile "Upload Media". Filter by kind=image|video; paginated.',
        operationId: 'listMyMedia',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'kind', in: 'query', schema: { type: 'string', enum: ['image', 'video'] } },
          { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 60, default: 30 } },
        ],
        responses: {
          '200': {
            description:
              'media: [{ id, userId, kind: "image"|"video", url, mimeType, sizeBytes, createdAt }] + page/limit/total/totalPages',
          },
          '401': { description: 'Missing or invalid access token' },
        },
      },
      post: {
        tags: ['users'],
        summary:
          'Upload one gallery item — multipart/form-data with a single `image` OR `video` file field (same rules as post media: JPG/PNG/GIF/WebP ≤15 MB, MP4/MOV/WebM ≤200 MB, signature-verified).',
        operationId: 'uploadMyMedia',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'multipart/form-data': {
              schema: {
                type: 'object',
                properties: {
                  image: { type: 'string', format: 'binary', description: 'JPG/PNG/GIF/WebP, max 15 MB' },
                  video: { type: 'string', format: 'binary', description: 'MP4/MOV/WebM, max 200 MB — send image OR video, not both' },
                },
              },
            },
          },
        },
        responses: {
          '201': { description: 'The created media record: { media: { id, userId, kind, url, mimeType, sizeBytes, createdAt } }' },
          '400': { description: 'No file attached' },
          '401': { description: 'Missing or invalid access token' },
          '413': { description: 'Image > 15 MB / video > 200 MB' },
          '415': { description: 'Not a valid image or video type' },
        },
      },
    },
    '/users/me/media/{mediaId}': {
      delete: {
        tags: ['users'],
        summary:
          'Delete one of the caller\'s gallery items — removes the row and the stored file.',
        operationId: 'deleteMyMedia',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'mediaId', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        responses: {
          '200': { description: '{ mediaId, deleted: true }' },
          '401': { description: 'Missing or invalid access token' },
          '404': { description: 'Media not found or not owned by the caller' },
        },
      },
    },
    '/users/{id}/media': {
      get: {
        tags: ['users'],
        summary:
          'A member\'s public profile gallery (photos + videos) — same visibility rules as GET /users/{id}: 404 for deleted/suspended/hidden/non-members.',
        operationId: 'listMemberMedia',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } },
          { name: 'kind', in: 'query', schema: { type: 'string', enum: ['image', 'video'] } },
          { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 60, default: 30 } },
        ],
        responses: {
          '200': { description: 'media: [{ id, userId, kind, url, mimeType, sizeBytes, createdAt }] + page/limit/total/totalPages' },
          '404': { description: 'Member not found or not publicly visible' },
        },
      },
    },
    '/users/newest': {
      get: {
        tags: ['users'],
        summary:
          'Newest members for the public homepage — active, non-suspended members only (guides and admins excluded), ordered by registration date. Optional Bearer auth: isFavorite reflects the caller.',
        operationId: 'newestMembers',
        parameters: [
          {
            name: 'limit',
            in: 'query',
            schema: { type: 'integer', minimum: 1, maximum: 50, default: 15 },
          },
        ],
        responses: {
          '200': {
            description:
              'Newest member cards: id, username, first/last name, sex, age, country, profileImage, online',
          },
        },
      },
    },
    '/users/birthdays': {
      get: {
        tags: ['users'],
        summary:
          "Today's birthdays — active members whose dob month-day matches today (Feb-29 birthdays included on Mar-1 of non-leap years; legacy front_member_birthdays). Optional Bearer auth: isFavorite reflects the caller, and a caller whose own birthday is today also gets isMyBirthday + shared — members sharing their month-day (legacy user-friends-bday).",
        operationId: 'birthdayMembers',
        parameters: [
          {
            name: 'limit',
            in: 'query',
            schema: { type: 'integer', minimum: 1, maximum: 50, default: 15 },
          },
        ],
        responses: {
          '200': {
            description:
              '{ members: member cards + zodiac, isMyBirthday, shared: member cards + zodiac }',
          },
        },
      },
    },
    '/users/{id}': {
      get: {
        tags: ['users'],
        summary:
          'Public member profile — full profile minus private fields (age instead of dob; zip/timezone omitted). 404 unless the user is an active, visible member. Optional Bearer auth: isFavorite reflects the caller.',
        operationId: 'getPublicMember',
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'integer', minimum: 1 },
          },
        ],
        responses: {
          '200': {
            description:
              'member: id, username, online, profileImage, coverImage, backgroundMusic, first/last name, sex, age, maritalStatus, race/religion/height/education, languages, traits, interests, nationalities, lookingToMeet, writeSomething/about, primary/secondary location (country/state/city), visitedCountries, visitingCountries, planningCountries',
          },
          '404': { description: 'Member not found or not publicly visible' },
        },
      },
    },
    '/discovery/members': {
      get: {
        tags: ['discovery'],
        summary:
          'Search active, visible Member profiles only. Recommended profile completeness order is the default. Optional Bearer auth: each card\'s isFavorite reflects the caller.',
        operationId: 'discoverMembers',
        parameters: [
          {
            name: 'q',
            in: 'query',
            schema: { type: 'string', minLength: 1, maxLength: 80 },
            description:
              'Matches member name (phrase) OR their free-text interests — every word of 2+ characters must appear in the member\'s interests, e.g. "french tutor", "learn french", "trekking".',
          },
          { name: 'ageMin', in: 'query', schema: { type: 'integer', minimum: 18, maximum: 99 } },
          { name: 'ageMax', in: 'query', schema: { type: 'integer', minimum: 18, maximum: 99 } },
          { name: 'gender', in: 'query', schema: { type: 'string', enum: ['male', 'female'] } },
          {
            name: 'countryCode',
            in: 'query',
            schema: { type: 'string', pattern: '^[A-Za-z]{2}$' },
          },
          { name: 'stateId', in: 'query', schema: { type: 'integer', minimum: 1 } },
          { name: 'city', in: 'query', schema: { type: 'string', maxLength: 120 } },
          { name: 'language', in: 'query', schema: { type: 'string', maxLength: 60 } },
          {
            name: 'lookingToMeet',
            in: 'query',
            schema: { type: 'string', enum: ['man', 'woman', 'man_or_woman', 'other'] },
          },
          {
            name: 'maritalStatus',
            in: 'query',
            schema: {
              type: 'string',
              enum: [
                'available',
                'seeing_someone',
                'complicated',
                'single',
                'married',
                'separated',
                'divorced',
                'widowed',
              ],
            },
          },
          { name: 'raceId', in: 'query', schema: { type: 'integer', minimum: 1 } },
          { name: 'religionId', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 7 } },
          {
            name: 'trait',
            in: 'query',
            description:
              'Preset value (non_smoker, vegetarian, tourist_guide) or a custom trait label',
            schema: { type: 'string', maxLength: 60 },
          },
          {
            name: 'sort',
            in: 'query',
            schema: {
              type: 'string',
              enum: ['recommended', 'newest', 'age_asc', 'age_desc'],
              default: 'recommended',
            },
          },
          {
            name: 'page',
            in: 'query',
            schema: { type: 'integer', minimum: 1, maximum: 1000000, default: 1 },
          },
          {
            name: 'limit',
            in: 'query',
            schema: { type: 'integer', minimum: 1, maximum: 50, default: 15 },
          },
        ],
        responses: {
          '200': {
            description:
              'Page of public member cards with page, limit, total and totalPages. Results omit email, date of birth and private account fields.',
          },
          '400': { description: 'Invalid search, filter, sort or pagination parameter' },
        },
      },
    },
    '/discovery/members/matches': {
      get: {
        tags: ['discovery'],
        summary:
          'Interest-based member matching for the logged-in member. Compares the caller\'s free-text interests against every eligible member\'s interests, ranks by matchScore and returns each member\'s matched interest pairs. Only user_interests rows are compared — trait chips do not participate. priority: TEACHING_MATCH (member can teach a subject the viewer wants to learn) > STRONG_MATCH > GENERAL_MATCH. Blocked pairs, non-members and the caller are excluded. hasInterests is false when the caller has saved no interests.',
        operationId: 'matchMembers',
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: 'page',
            in: 'query',
            schema: { type: 'integer', minimum: 1, maximum: 1000000, default: 1 },
          },
          {
            name: 'limit',
            in: 'query',
            schema: { type: 'integer', minimum: 1, maximum: 50, default: 15 },
          },
        ],
        responses: {
          '200': {
            description:
              '{ members: [{ id, firstName, lastName, gender, age, location, languages, profileImage, coverImage, lookingToMeet, maritalStatus, traits, interests, isFavorite, friendStatus, matchedInterests: [{ userInterest, memberInterest, matchType }], matchedInterestsCount, matchScore, priority }], hasInterests, page, limit, total, totalPages }',
          },
          '400': { description: 'Invalid pagination parameter' },
          '401': { description: 'Authentication required' },
        },
      },
    },
    '/discovery/members/matched-all': {
      get: {
        tags: ['discovery'],
        summary:
          'Every eligible member scored by interest match — same engine as /members/matches but unfiltered: members sorted by matchPercentage DESC (0–100), members with no matching or no interests score 0 and appear last (priority null). Accepts the same filters as GET /discovery/members (q, ageMin/ageMax, gender, countryCode/stateId/city, language, lookingToMeet, maritalStatus, raceId, religionId, trait); sort orders members whose score is equal — matched members still come first. Only user_interests rows are compared — trait chips do not participate. Blocked pairs, non-members and the caller are excluded. hasInterests is false when the caller has saved no interests — everyone then scores 0.',
        operationId: 'matchedAllMembers',
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: 'page',
            in: 'query',
            schema: { type: 'integer', minimum: 1, maximum: 1000000, default: 1 },
          },
          {
            name: 'limit',
            in: 'query',
            schema: { type: 'integer', minimum: 1, maximum: 50, default: 15 },
          },
          {
            name: 'q / ageMin / ageMax / gender / countryCode / stateId / city / language / lookingToMeet / maritalStatus / raceId / religionId / trait / sort',
            in: 'query',
            schema: { type: 'string' },
            description:
              'Same filters as GET /discovery/members — see that endpoint for details. sort only orders members with equal matchPercentage.',
          },
        ],
        responses: {
          '200': {
            description:
              '{ members: [{ id, firstName, lastName, gender, age, location, languages, profileImage, coverImage, lookingToMeet, maritalStatus, traits, interests, isFavorite, friendStatus, matchedInterests: [{ userInterest, memberInterest, matchType }], matchedInterestsCount, matchPercentage, priority|null }], hasInterests, page, limit, total, totalPages }',
          },
          '400': { description: 'Invalid pagination parameter' },
          '401': { description: 'Authentication required' },
        },
      },
    },
    '/reference/options': {
      get: {
        tags: ['reference-data'],
        summary:
          'Dropdown options for profile/registration forms: countries, races, heights, educations, religions, marital statuses, sex, trait presets (custom labels also accepted), looking-to-meet.',
        operationId: 'referenceOptions',
        responses: {
          '200': { description: 'All option lists' },
        },
      },
    },
    '/reference/countries/{code}/states': {
      get: {
        tags: ['reference-data'],
        summary: 'States/provinces of one country (ISO alpha-2 code) for cascading selects.',
        operationId: 'countryStates',
        parameters: [
          {
            name: 'code',
            in: 'path',
            required: true,
            schema: { type: 'string', minLength: 2, maxLength: 2, example: 'US' },
          },
        ],
        responses: {
          '200': { description: 'Country plus its states' },
          '400': { description: 'Unknown country code' },
        },
      },
    },
    // ---- posts ----
    '/posts': {
      get: {
        tags: ['posts'],
        summary: 'Paginated post feed, newest first. Optional Bearer token personalises visibility, isLiked, isSaved. Guests see public posts only',
        operationId: 'listPosts',
        parameters: [{ name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } }, { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50, default: 10 } }, { name: 'userId', in: 'query', schema: { type: 'integer', minimum: 1 }, description: 'Only this author (the owner sees all own posts)' }, { name: 'type', in: 'query', schema: { type: 'string', enum: ['story', 'status'] } }, { name: 'feed', in: 'query', schema: { type: 'string', enum: ['all', 'friends'], default: 'all' }, description: 'friends = only posts by my friends (token required)' }, { name: 'source', in: 'query', schema: { type: 'string', enum: ['app', 'legacy', 'admin'] }, description: 'app = community posts only, admin = official/admin-authored only, legacy = imported archive' }],
        responses: {
          '200': { description: 'Page of posts', content: { 'application/json': { schema: { $ref: '#/components/schemas/PostListResponse' } } } },
          '400': { description: 'Validation failed' },
          '401': { description: 'feed=friends without a token' },
        },
      },
      post: {
        tags: ['posts'],
        summary: 'Create a story or status post (JSON, or multipart with an optional image/video)',
        operationId: 'createPost',
        security: [{ bearerAuth: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/PostCreateRequest' } }, 'multipart/form-data': { schema: { type: 'object', required: ['post'], properties: { post: { type: 'string', description: 'PostCreateRequest as a JSON string' }, image: { type: 'string', format: 'binary', description: 'Optional image: JPG/PNG/GIF/WebP, max 15 MB' }, video: { type: 'string', format: 'binary', description: 'Optional video: MP4/MOV/WebM, max 200 MB (send image OR video, not both)' } } } } } },
        responses: {
          '201': { description: 'Post created — mediaType is image or video', content: { 'application/json': { schema: { $ref: '#/components/schemas/PostResponse' } } } },
          '400': { description: 'Validation failed (imageUrl strings are rejected — upload the file)' },
          '401': { description: 'Missing or invalid token' },
          '413': { description: 'Image larger than 15 MB / video larger than 200 MB' },
          '415': { description: 'Not a valid image (JPG/PNG/GIF/WebP) or video (MP4/MOV/WebM)' },
        },
      },
    },
    '/posts/saved': {
      get: {
        tags: ['posts'],
        summary: 'My saved (bookmarked) posts, most recently saved first',
        operationId: 'listSavedPosts',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } }, { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50, default: 10 } }],
        responses: {
          '200': { description: 'Page of posts', content: { 'application/json': { schema: { $ref: '#/components/schemas/PostListResponse' } } } },
          '401': { description: 'Missing or invalid token' },
        },
      },
    },
    '/posts/reports': {
      get: {
        tags: ['posts'],
        summary: 'Post reports — admin only',
        operationId: 'listPostReports',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } }, { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } }, { name: 'status', in: 'query', schema: { type: 'string', enum: ['open', 'reviewed', 'dismissed', 'actioned'] } }],
        responses: {
          '200': { description: '{ reports, page, limit, total, totalPages }', content: { 'application/json': { schema: { $ref: '#/components/schemas/PostReportListResponse' } } } },
          '401': { description: 'Missing or invalid token' },
          '403': { description: 'Admins only' },
        },
      },
    },
    '/posts/reports/{reportId}': {
      patch: {
        tags: ['posts'],
        summary: 'Set a report status — admin only',
        operationId: 'updatePostReport',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'reportId', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/PostReportStatusRequest' } } } },
        responses: {
          '200': { description: 'Updated report', content: { 'application/json': { schema: { $ref: '#/components/schemas/PostReportResponse' } } } },
          '403': { description: 'Admins only' },
          '404': { description: 'Report not found' },
        },
      },
    },
    '/posts/{id}': {
      get: {
        tags: ['posts'],
        summary: 'Post detail. Optional Bearer token personalises visibility, isLiked, isSaved',
        operationId: 'getPost',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        responses: {
          '200': { description: 'Post detail', content: { 'application/json': { schema: { $ref: '#/components/schemas/PostResponse' } } } },
          '404': { description: 'Post not found or not visible to you' },
        },
      },
      patch: {
        tags: ['posts'],
        summary: 'Update a post — owner or admin. type is immutable; imageUrl: null removes the image',
        operationId: 'updatePost',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/PostUpdateRequest' } } } },
        responses: {
          '200': { description: 'Updated post', content: { 'application/json': { schema: { $ref: '#/components/schemas/PostResponse' } } } },
          '400': { description: 'Validation failed' },
          '401': { description: 'Missing or invalid token' },
          '404': { description: 'Post not found (or not yours)' },
        },
      },
      delete: {
        tags: ['posts'],
        summary: 'Delete a post (and its uploaded image) — owner or admin',
        operationId: 'deletePost',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        responses: {
          '200': { description: '{ deleted: true }' },
          '401': { description: 'Missing or invalid token' },
          '404': { description: 'Post not found (or not yours)' },
        },
      },
    },
    '/posts/{id}/image': {
      post: {
        tags: ['posts'],
        summary: 'Upload or replace the post media — image or video (old uploaded file is deleted) — owner or admin',
        operationId: 'uploadPostMedia',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        requestBody: { required: true, content: { 'multipart/form-data': { schema: { type: 'object', properties: { image: { type: 'string', format: 'binary', description: 'JPG/PNG/GIF/WebP, max 15 MB' }, video: { type: 'string', format: 'binary', description: 'MP4/MOV/WebM, max 200 MB (send image OR video, not both)' } } } } } },
        responses: {
          '200': { description: 'Updated post — mediaType reflects the new media', content: { 'application/json': { schema: { $ref: '#/components/schemas/PostResponse' } } } },
          '400': { description: 'No file' },
          '404': { description: 'Post not found (or not yours)' },
          '413': { description: 'Image larger than 15 MB / video larger than 200 MB' },
          '415': { description: 'Not a valid image (JPG/PNG/GIF/WebP) or video (MP4/MOV/WebM)' },
        },
      },
      delete: {
        tags: ['posts'],
        summary: 'Remove the post image/video — owner or admin',
        operationId: 'deletePostImage',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        responses: {
          '200': { description: 'Updated post', content: { 'application/json': { schema: { $ref: '#/components/schemas/PostResponse' } } } },
          '404': { description: 'Post not found (or not yours)' },
        },
      },
    },
    '/posts/{id}/photo': {
      post: {
        tags: ['posts'],
        summary: 'Upload or replace the post photo — images only (JPG/PNG/GIF/WebP ≤ 15 MB) — owner or admin',
        operationId: 'uploadPostPhoto',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        requestBody: { required: true, content: { 'multipart/form-data': { schema: { type: 'object', required: ['photo'], properties: { photo: { type: 'string', format: 'binary', description: 'JPG/PNG/GIF/WebP, max 15 MB' } } } } } },
        responses: {
          '200': { description: 'Updated post — mediaType is image', content: { 'application/json': { schema: { $ref: '#/components/schemas/PostResponse' } } } },
          '400': { description: 'No photo file' },
          '404': { description: 'Post not found (or not yours)' },
          '413': { description: 'Image larger than 15 MB' },
          '415': { description: 'Not a valid image — videos go to POST /posts/{id}/video' },
        },
      },
    },
    '/posts/{id}/video': {
      post: {
        tags: ['posts'],
        summary: 'Upload or replace the post video — videos only (MP4/MOV/WebM ≤ 200 MB) — owner or admin',
        operationId: 'uploadPostVideo',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        requestBody: { required: true, content: { 'multipart/form-data': { schema: { type: 'object', required: ['video'], properties: { video: { type: 'string', format: 'binary', description: 'MP4/MOV/WebM, max 200 MB' } } } } } },
        responses: {
          '200': { description: 'Updated post — mediaType is video', content: { 'application/json': { schema: { $ref: '#/components/schemas/PostResponse' } } } },
          '400': { description: 'No video file' },
          '404': { description: 'Post not found (or not yours)' },
          '413': { description: 'Video larger than 200 MB' },
          '415': { description: 'Not a valid video — images go to POST /posts/{id}/photo' },
        },
      },
    },
    '/posts/{id}/like': {
      put: {
        tags: ['posts'],
        summary: 'Like a post',
        operationId: 'likePost',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        responses: {
          '200': { description: '{ isLiked: true, likeCount } — idempotent', content: { 'application/json': { schema: { $ref: '#/components/schemas/LikeResponse' } } } },
          '404': { description: 'Post not found or not visible' },
        },
      },
      delete: {
        tags: ['posts'],
        summary: 'Unlike a post',
        operationId: 'unlikePost',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        responses: {
          '200': { description: '{ isLiked: false, likeCount } — idempotent', content: { 'application/json': { schema: { $ref: '#/components/schemas/LikeResponse' } } } },
          '404': { description: 'Post not found or not visible' },
        },
      },
    },
    '/posts/{id}/save': {
      put: {
        tags: ['posts'],
        summary: 'Save (bookmark) a post',
        operationId: 'savePost',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        responses: {
          '200': { description: '{ isSaved: true } — idempotent' },
          '404': { description: 'Post not found or not visible' },
        },
      },
      delete: {
        tags: ['posts'],
        summary: 'Un-save a post',
        operationId: 'unsavePost',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        responses: {
          '200': { description: '{ isSaved: false } — idempotent' },
          '404': { description: 'Post not found' },
        },
      },
    },
    '/posts/{id}/report': {
      post: {
        tags: ['posts'],
        summary: 'Report a post (one report per user per post)',
        operationId: 'reportPost',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/PostReportRequest' } } } },
        responses: {
          '201': { description: '{ id, postId, reason, note, status: open }' },
          '400': { description: 'Validation failed / own post' },
          '404': { description: 'Post not found or not visible' },
          '409': { description: 'ALREADY_REPORTED' },
        },
      },
    },
    '/posts/{id}/comments': {
      get: {
        tags: ['posts'],
        summary: 'Top-level comments with replyCount and the first 3 replies. Optional Bearer token personalises visibility, isLiked, isSaved',
        operationId: 'listPostComments',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }, { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } }, { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50, default: 10 } }, { name: 'sort', in: 'query', schema: { type: 'string', enum: ['oldest', 'newest'], default: 'oldest' } }],
        responses: {
          '200': { description: 'Page of comments', content: { 'application/json': { schema: { $ref: '#/components/schemas/CommentListResponse' } } } },
          '404': { description: 'Post not found or not visible' },
        },
      },
      post: {
        tags: ['posts'],
        summary: 'Comment on a post; parentId makes it a reply (a reply to a reply attaches to the top-level comment)',
        operationId: 'addPostComment',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/CommentCreateRequest' } } } },
        responses: {
          '201': { description: 'Comment created', content: { 'application/json': { schema: { $ref: '#/components/schemas/CommentResponse' } } } },
          '400': { description: 'Validation failed' },
          '401': { description: 'Missing or invalid token' },
          '404': { description: 'Post or parent comment not found / not visible' },
        },
      },
    },
    '/posts/{id}/comments/{commentId}/replies': {
      get: {
        tags: ['posts'],
        summary: 'Replies of a top-level comment, oldest first. Optional Bearer token personalises visibility, isLiked, isSaved',
        operationId: 'listCommentReplies',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }, { name: 'commentId', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }, { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } }, { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50, default: 10 } }],
        responses: {
          '200': { description: '{ replies, page, limit, total, totalPages }', content: { 'application/json': { schema: { $ref: '#/components/schemas/ReplyListResponse' } } } },
          '404': { description: 'Post or comment not found' },
        },
      },
      post: {
        tags: ['posts'],
        summary: 'Reply to a comment',
        operationId: 'replyToComment',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }, { name: 'commentId', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/CommentUpdateRequest' } } } },
        responses: {
          '201': { description: 'Reply created', content: { 'application/json': { schema: { $ref: '#/components/schemas/CommentResponse' } } } },
          '404': { description: 'Post or comment not found / not visible' },
        },
      },
    },
    '/posts/{id}/comments/{commentId}': {
      patch: {
        tags: ['posts'],
        summary: 'Edit a comment — author or admin',
        operationId: 'updatePostComment',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }, { name: 'commentId', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/CommentUpdateRequest' } } } },
        responses: {
          '200': { description: 'Updated comment', content: { 'application/json': { schema: { $ref: '#/components/schemas/CommentResponse' } } } },
          '404': { description: 'Comment not found (or not yours)' },
        },
      },
      delete: {
        tags: ['posts'],
        summary: 'Delete a comment — author or admin. A top-level comment with replies is soft-deleted ("This comment was deleted.")',
        operationId: 'deletePostComment',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }, { name: 'commentId', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        responses: {
          '200': { description: '{ deleted: true }' },
          '404': { description: 'Comment not found (or not yours)' },
        },
      },
    },
    '/posts/{id}/comments/{commentId}/like': {
      put: {
        tags: ['posts'],
        summary: 'Like a comment',
        operationId: 'likeComment',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }, { name: 'commentId', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        responses: {
          '200': { description: '{ isLiked: true, likeCount } — idempotent', content: { 'application/json': { schema: { $ref: '#/components/schemas/LikeResponse' } } } },
          '404': { description: 'Comment not found or not visible' },
        },
      },
      delete: {
        tags: ['posts'],
        summary: 'Unlike a comment',
        operationId: 'unlikeComment',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }, { name: 'commentId', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        responses: {
          '200': { description: '{ isLiked: false, likeCount } — idempotent', content: { 'application/json': { schema: { $ref: '#/components/schemas/LikeResponse' } } } },
          '404': { description: 'Comment not found or not visible' },
        },
      },
    },
    '/connections': {
      get: {
        tags: ['connections'],
        summary: 'My connections — member or guide view',
        operationId: 'listConnections',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['pending', 'accepted', 'declined'] } },
          { name: 'type', in: 'query', schema: { type: 'string', enum: ['sent', 'received', 'all'], default: 'all' } },
          { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
        ],
        responses: {
          '200': {
            description: 'Page of my connections with party details',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/ConnectionListResponse' } },
            },
          },
          '401': { description: 'Missing or invalid token' },
        },
      },
      post: {
        tags: ['connections'],
        summary: 'Send a connection request — member→guide or guide→member',
        operationId: 'createConnection',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/ConnectionCreateRequest' } },
          },
        },
        responses: {
          '201': {
            description: 'Request created (or a previously declined request re-opened)',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/ConnectionResponse' } },
            },
          },
          '400': { description: 'Validation failed or self-request' },
          '401': { description: 'Missing or invalid token' },
          '403': { description: 'Wrong role for the chosen direction' },
          '404': { description: 'Guide or member not found' },
          '409': { description: 'Pending request already exists or already connected' },
        },
      },
    },
    '/connections/{id}': {
      get: {
        tags: ['connections'],
        summary: 'Connection detail — parties only',
        operationId: 'getConnection',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } },
        ],
        responses: {
          '200': {
            description: 'Connection with member + guide details',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/ConnectionResponse' } },
            },
          },
          '401': { description: 'Missing or invalid token' },
          '404': { description: 'Connection not found or not yours' },
        },
      },
    },
    '/connections/{id}/accept': {
      patch: {
        tags: ['connections'],
        summary: 'Accept a pending request — recipient only',
        operationId: 'acceptConnection',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } },
        ],
        responses: {
          '200': {
            description: 'Connection accepted — parties may now chat',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/ConnectionResponse' } },
            },
          },
          '401': { description: 'Missing or invalid token' },
          '404': { description: 'Connection not found or not yours' },
          '409': { description: 'Request already responded to' },
        },
      },
    },
    '/connections/{id}/decline': {
      patch: {
        tags: ['connections'],
        summary: 'Decline a pending request — recipient only',
        operationId: 'declineConnection',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } },
        ],
        responses: {
          '200': {
            description: 'Connection declined — chat stays closed',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/ConnectionResponse' } },
            },
          },
          '401': { description: 'Missing or invalid token' },
          '404': { description: 'Connection not found or not yours' },
          '409': { description: 'Request already responded to' },
        },
      },
    },
    '/guide-bookings': {
      get: {
        tags: ['guide-bookings'],
        summary: 'My guide bookings — member sent view or guide received view',
        operationId: 'listGuideBookings',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['pending', 'accepted', 'declined', 'cancelled'] } },
          { name: 'type', in: 'query', schema: { type: 'string', enum: ['sent', 'received', 'all'], default: 'all' } },
          { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
        ],
        responses: {
          '200': {
            description: 'Page of my booking requests with party details',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/GuideBookingListResponse' } },
            },
          },
          '401': { description: 'Missing or invalid token' },
        },
      },
      post: {
        tags: ['guide-bookings'],
        summary: 'Send a booking request to a published guide — member only',
        operationId: 'createGuideBooking',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/GuideBookingCreateRequest' } },
          },
        },
        responses: {
          '201': {
            description: 'Pending booking request created and addressed to the guide',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/GuideBookingResponse' } },
            },
          },
          '400': { description: 'Validation failed or self-booking attempt' },
          '401': { description: 'Missing or invalid token' },
          '403': { description: 'Only members can create booking requests' },
          '404': { description: 'Guide not found or not published' },
          '409': { description: 'An active overlapping booking request already exists' },
        },
      },
    },
    '/guide-bookings/{id}': {
      get: {
        tags: ['guide-bookings'],
        summary: 'Guide booking detail — member/guide parties only',
        operationId: 'getGuideBooking',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } },
        ],
        responses: {
          '200': {
            description: 'Booking with member + guide details',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/GuideBookingResponse' } },
            },
          },
          '401': { description: 'Missing or invalid token' },
          '404': { description: 'Booking not found or not yours' },
        },
      },
    },
    '/guide-bookings/{id}/accept': {
      patch: {
        tags: ['guide-bookings'],
        summary: 'Accept a pending booking request — addressed guide only',
        operationId: 'acceptGuideBooking',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } },
        ],
        responses: {
          '200': {
            description: 'Booking accepted',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/GuideBookingResponse' } },
            },
          },
          '401': { description: 'Missing or invalid token' },
          '404': { description: 'Booking not found or not yours' },
          '409': { description: 'Booking already answered or cancelled' },
        },
      },
    },
    '/guide-bookings/{id}/decline': {
      patch: {
        tags: ['guide-bookings'],
        summary: 'Decline a pending booking request — addressed guide only',
        operationId: 'declineGuideBooking',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } },
        ],
        responses: {
          '200': {
            description: 'Booking declined',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/GuideBookingResponse' } },
            },
          },
          '401': { description: 'Missing or invalid token' },
          '404': { description: 'Booking not found or not yours' },
          '409': { description: 'Booking already answered or cancelled' },
        },
      },
    },
    '/guide-bookings/{id}/cancel': {
      patch: {
        tags: ['guide-bookings'],
        summary: 'Cancel a pending or accepted booking — requesting member only',
        operationId: 'cancelGuideBooking',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } },
        ],
        responses: {
          '200': {
            description: 'Booking cancelled',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/GuideBookingResponse' } },
            },
          },
          '401': { description: 'Missing or invalid token' },
          '404': { description: 'Booking not found or not yours' },
          '409': { description: 'Booking can no longer be cancelled' },
        },
      },
    },
    '/guide-reviews': {
      get: {
        tags: ['guide-reviews'],
        summary: 'Published reviews for a guide — public',
        operationId: 'listGuideReviews',
        parameters: [
          { name: 'guideId', in: 'query', required: true, schema: { type: 'integer', minimum: 1 } },
          { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50, default: 10 } },
        ],
        responses: {
          '200': {
            description: 'Page of published reviews with author details',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/GuideReviewListResponse' } },
            },
          },
          '400': { description: 'Validation failed' },
          '404': { description: 'Guide not found or not published' },
        },
      },
      post: {
        tags: ['guide-reviews'],
        summary: 'Review a guide after an accepted booking reaches its end date — member only',
        operationId: 'createGuideReview',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/GuideReviewCreateRequest' } },
          },
        },
        responses: {
          '201': {
            description: 'Published review created',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/GuideReviewResponse' } },
            },
          },
          '400': { description: 'Validation failed' },
          '401': { description: 'Missing or invalid token' },
          '403': { description: 'Only members can review guides' },
          '404': { description: 'Booking not found or not yours' },
          '409': { description: 'Booking is not reviewable or a review already exists' },
        },
      },
    },
    '/guide-reviews/{id}': {
      patch: {
        tags: ['guide-reviews'],
        summary: 'Update my guide review — review author only',
        operationId: 'updateGuideReview',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/GuideReviewUpdateRequest' } },
          },
        },
        responses: {
          '200': {
            description: 'Review updated',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/GuideReviewResponse' } },
            },
          },
          '400': { description: 'Validation failed' },
          '401': { description: 'Missing or invalid token' },
          '404': { description: 'Review not found or not yours' },
          '409': { description: 'Review can no longer be updated' },
        },
      },
      delete: {
        tags: ['guide-reviews'],
        summary: 'Delete my guide review — review author only',
        operationId: 'deleteGuideReview',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } },
        ],
        responses: {
          '200': {
            description: 'Review deleted',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/GuideReviewDeleteResponse' } },
            },
          },
          '401': { description: 'Missing or invalid token' },
          '404': { description: 'Review not found or not yours' },
          '409': { description: 'Review can no longer be deleted' },
        },
      },
    },
    '/guides/me/profile': {
      get: {
        tags: ['guides'],
        summary: 'My guide profile — empty shell when none exists yet',
        operationId: 'getMyGuideProfile',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description: 'The guide\'s own profile (or empty defaults before first save)',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/GuideProfileResponse' } },
            },
          },
          '401': { description: 'Missing or invalid token' },
          '403': { description: 'Not a guide' },
        },
      },
      patch: {
        tags: ['guides'],
        summary: 'Create or partially update my guide profile',
        operationId: 'upsertMyGuideProfile',
        security: [{ bearerAuth: [] }],
        description:
          'Creates the profile on first call; afterwards only supplied fields change. null clears a field, [] clears an array. verificationStatus/profileStatus are rejected.',
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/GuideProfileUpdateRequest' } },
          },
        },
        responses: {
          '200': {
            description: 'Saved profile',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/GuideProfileResponse' } },
            },
          },
          '400': { description: 'Validation failed or restricted field sent' },
          '401': { description: 'Missing or invalid token' },
          '403': { description: 'Not a guide' },
        },
      },
    },
    '/guides/me/profile/cover': {
      post: {
        tags: ['guides'],
        summary: 'Upload/replace cover photo — JPG/PNG/WebP, max 15 MB',
        operationId: 'uploadGuideCover',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'multipart/form-data': {
              schema: {
                type: 'object',
                required: ['file'],
                properties: { file: { type: 'string', format: 'binary' } },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'New cover image URL',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/GuideCoverResponse' } },
            },
          },
          '400': { description: 'Missing file or over 15 MB' },
          '401': { description: 'Missing or invalid token' },
          '403': { description: 'Not a guide' },
          '415': { description: 'Not a valid JPG/PNG/WebP image' },
        },
      },
      delete: {
        tags: ['guides'],
        summary: 'Remove cover photo',
        operationId: 'deleteGuideCover',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description: 'Cover image removed',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/GuideCoverResponse' } },
            },
          },
          '401': { description: 'Missing or invalid token' },
          '403': { description: 'Not a guide' },
        },
      },
    },
    '/guides/me/profile/photo': {
      post: {
        tags: ['guides'],
        summary: 'Upload/replace profile photo — JPG/PNG/WebP, max 15 MB',
        operationId: 'uploadGuideProfileImage',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'multipart/form-data': {
              schema: {
                type: 'object',
                required: ['file'],
                properties: { file: { type: 'string', format: 'binary' } },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'New profile image URL',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/GuideProfileImageResponse' } },
            },
          },
          '400': { description: 'Missing file or over 15 MB' },
          '401': { description: 'Missing or invalid token' },
          '403': { description: 'Not a guide' },
          '415': { description: 'Not a valid JPG/PNG/WebP image' },
        },
      },
      delete: {
        tags: ['guides'],
        summary: 'Remove profile photo',
        operationId: 'deleteGuideProfileImage',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description: 'Profile image removed',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/GuideProfileImageResponse' } },
            },
          },
          '401': { description: 'Missing or invalid token' },
          '403': { description: 'Not a guide' },
        },
      },
    },
    '/contact': {
      post: {
        tags: ['contact'],
        summary:
          'Public contact form — forwards name/email/subject/message to the admin inbox. ' +
          'Anonymous; hidden `website` honeypot + rate limit for spam.',
        operationId: 'submitContact',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name', 'email', 'subject', 'message'],
                properties: {
                  name: { type: 'string', minLength: 2, maxLength: 80 },
                  email: { type: 'string', format: 'email' },
                  subject: { type: 'string', minLength: 2, maxLength: 150 },
                  message: { type: 'string', minLength: 10, maxLength: 5000 },
                  website: {
                    type: 'string',
                    description: 'Honeypot — must stay empty; filled submissions are silently accepted',
                  },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: '{ message: "Thank you — your message has been sent." }' },
          '400': { description: 'Validation failed' },
          '429': { description: 'Rate limited (5 per 15 min per IP)' },
        },
      },
    },
    '/content/pages': {
      get: {
        tags: ['content'],
        summary:
          'Published CMS pages — slug + title list for footers/navigation (About Us, Terms of Use, Privacy Policy). Anonymous; bodies are not included.',
        operationId: 'listContentPages',
        responses: {
          '200': {
            description:
              'pages: [{ slug, title, updatedAt }] — published pages only, ordered by slug',
          },
        },
      },
    },
    '/content/pages/{slug}': {
      get: {
        tags: ['content'],
        summary:
          'One published CMS page with its sanitized HTML body (bodyHtml) — render inside a styled container. Anonymous; unpublished pages return 404.',
        operationId: 'getContentPage',
        parameters: [
          {
            name: 'slug',
            in: 'path',
            required: true,
            schema: { type: 'string', pattern: '^[a-z0-9]+(-[a-z0-9]+)*$', example: 'terms-of-use' },
          },
        ],
        responses: {
          '200': {
            description:
              'page: { slug, title, bodyHtml, image, viewCount, updatedAt } — bodyHtml is sanitized HTML (headings, paragraphs, lists, links, images, tables)',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/PublicContentPageResponse' } },
            },
          },
          '400': { description: 'Invalid slug format' },
          '404': { description: 'Page not found or not published' },
        },
      },
    },
    '/favorites': {
      get: {
        tags: ['favorites'],
        summary:
          'The logged-in user\'s complete favourites list — members and published guides in one response, newest first.',
        operationId: 'listFavorites',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description:
              'favorites: [{ id, type (member|guide), firstName, lastName, username, profileImage, coverImage, headline (guides), location { country, state, city } }]',
          },
          '401': { description: 'Missing or invalid access token' },
        },
      },
    },
    '/favorites/{userId}': {
      get: {
        tags: ['favorites'],
        summary: 'Whether the logged-in user already favourites this member or guide.',
        operationId: 'getFavoriteStatus',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'userId', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } },
        ],
        responses: {
          '200': { description: '{ isFavorite }' },
          '400': { description: 'Invalid user id' },
          '401': { description: 'Missing or invalid access token' },
        },
      },
      put: {
        tags: ['favorites'],
        summary:
          'Add a member or published guide to favourites. Idempotent — repeating PUT keeps a single row.',
        operationId: 'addFavorite',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'userId', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } },
        ],
        responses: {
          '200': { description: '{ isFavorite: true, type: member|guide }' },
          '400': { description: 'Invalid user id or self-favourite attempt' },
          '401': { description: 'Missing or invalid access token' },
          '404': { description: 'Target user not found or not publicly visible' },
        },
      },
      delete: {
        tags: ['favorites'],
        summary: 'Remove a member or guide from favourites. Idempotent.',
        operationId: 'removeFavorite',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'userId', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } },
        ],
        responses: {
          '200': { description: '{ isFavorite: false }' },
          '400': { description: 'Invalid user id' },
          '401': { description: 'Missing or invalid access token' },
        },
      },
    },
    '/guides': {
      get: {
        tags: ['guides'],
        summary: 'Public guide directory — published profiles only. Optional Bearer auth: isFavorite reflects the caller.',
        operationId: 'listGuides',
        parameters: [
          { name: 'q', in: 'query', schema: { type: 'string', maxLength: 80 }, description: 'Searches guide name, base city, country, headline, specialties, guiding areas and languages' },
          { name: 'language', in: 'query', schema: { type: 'string', maxLength: 60 } },
          { name: 'specialty', in: 'query', schema: { type: 'string', maxLength: 60 } },
          { name: 'maxHourlyRate', in: 'query', schema: { type: 'number', minimum: 0 }, description: 'Requires currency' },
          { name: 'currency', in: 'query', schema: { type: 'string', pattern: '^[A-Z]{3}$' } },
          { name: 'sort', in: 'query', schema: { type: 'string', enum: ['recommended', 'price_asc', 'experience_desc'], default: 'recommended' }, description: 'price_asc requires currency' },
          { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 12 } },
        ],
        responses: {
          '200': {
            description: 'Page of published guides',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/GuideListResponse' } },
            },
          },
          '400': { description: 'Invalid filters (e.g. price filter without currency)' },
        },
      },
    },
    '/guides/{id}': {
      get: {
        tags: ['guides'],
        summary: 'Public guide detail — published only. Optional Bearer auth: isFavorite reflects the caller.',
        operationId: 'getGuide',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } },
        ],
        responses: {
          '200': {
            description: 'Public guide detail',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/GuidePublicResponse' } },
            },
          },
          '404': { description: 'Guide not found, draft or suspended' },
        },
      },
    },
    '/guides/me/profile/publish': {
      post: {
        tags: ['guides'],
        summary: 'Publish my guide profile — makes it publicly listed',
        operationId: 'publishGuideProfile',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description: 'Published profile',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/GuideProfileResponse' } },
            },
          },
          '400': { description: 'Profile incomplete — details.missing lists required fields' },
          '401': { description: 'Missing or invalid token' },
          '403': { description: 'Not a guide' },
          '404': { description: 'No profile saved yet' },
        },
      },
    },
    '/health': {
      get: {
        tags: ['health'],
        summary: 'Service health check',
        operationId: 'getHealth',
        responses: {
          '200': {
            description: 'The API process is running',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/HealthResponse' } },
            },
          },
        },
      },
    },
    // ---- chat (REST side; live events are Socket.io — documentation/chat-and-calls.md) ----
    '/chat/conversations': {
      get: {
        tags: ['chat'],
        summary: 'My conversations — last message, unread count, other user (also GET /chat)',
        operationId: 'listConversations',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50, default: 20 } },
        ],
        responses: { '200': { description: 'Page of conversations' }, '401': { description: 'Missing or invalid token' } },
      },
      post: {
        tags: ['chat'],
        summary: 'Get or create the 1:1 conversation with a connected member',
        operationId: 'openConversation',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { type: 'object', required: ['userId'], properties: { userId: { type: 'integer', minimum: 1 } } },
            },
          },
        },
        responses: {
          '200': { description: 'Conversation { id, otherUser, canMessage }' },
          '403': { description: 'CHAT_NOT_ALLOWED — not connected or blocked' },
          '404': { description: 'User not found' },
        },
      },
    },
    '/chat/conversations/{id}': {
      delete: {
        tags: ['chat'],
        summary:
          'Clear the conversation for me — hides it from my inbox and all current history; reappears when the other party sends a new message',
        operationId: 'deleteConversation',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        responses: {
          '200': { description: '{ conversationId, deleted }' },
          '401': { description: 'Missing or invalid token' },
          '404': { description: 'Conversation not found' },
        },
      },
    },
    '/chat/conversations/{id}/messages': {
      get: {
        tags: ['chat'],
        summary: 'Message history (cursor): ?before=<msgId> for older, ?after=<msgId> to catch up',
        operationId: 'listMessages',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } },
          { name: 'before', in: 'query', schema: { type: 'integer', minimum: 1 } },
          { name: 'after', in: 'query', schema: { type: 'integer', minimum: 0 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 30 } },
        ],
        responses: { '200': { description: '{ messages (oldest→newest), nextCursor }' }, '404': { description: 'Conversation not found' } },
      },
      post: {
        tags: ['chat'],
        summary: 'Send a message — text, or media via attachmentId (sockets use message:send)',
        operationId: 'sendMessage',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  text: { type: 'string', maxLength: 2000, description: 'Message text (required) or caption for media' },
                  attachmentId: { type: 'integer', minimum: 1, description: 'From POST /attachments — makes this an image/video/file message' },
                  clientMsgId: { type: 'string', maxLength: 64 },
                },
              },
            },
          },
        },
        responses: { '201': { description: '{ message }' }, '403': { description: 'CHAT_NOT_ALLOWED' } },
      },
    },
    '/chat/conversations/{id}/messages/search': {
      get: {
        tags: ['chat'],
        summary: 'Search messages in a conversation (substring, newest page first)',
        operationId: 'searchMessages',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } },
          { name: 'q', in: 'query', required: true, schema: { type: 'string', minLength: 2, maxLength: 200 } },
          { name: 'before', in: 'query', schema: { type: 'integer', minimum: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50, default: 20 } },
        ],
        responses: { '200': { description: '{ messages, nextCursor }' }, '404': { description: 'Conversation not found' } },
      },
    },
    '/chat/conversations/{id}/attachments': {
      post: {
        tags: ['chat'],
        summary: 'Upload a chat file (multipart field "file") → attachmentId for the message send',
        operationId: 'uploadChatAttachment',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        requestBody: {
          required: true,
          content: { 'multipart/form-data': { schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } } } },
        },
        responses: { '201': { description: '{ attachment: { id, kind, url, fileName, mimeType, sizeBytes } } — images/videos/docs ≤ CHAT_MAX_FILE_SIZE_MB' }, '404': { description: 'Conversation not found' } },
      },
    },
    '/chat/conversations/{id}/pins': {
      get: {
        tags: ['chat'],
        summary: 'Pinned messages in a conversation (newest pin first)',
        operationId: 'listPins',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        responses: { '200': { description: '{ pins: [{ message, pinnedBy, pinnedAt }] }' } },
      },
    },
    '/chat/conversations/{id}/pin': {
      put: {
        tags: ['chat'],
        summary: 'Pin a message — either participant may pin',
        operationId: 'pinMessage',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['messageId'], properties: { messageId: { type: 'integer', minimum: 1 } } } } },
        },
        responses: { '200': { description: 'Pinned; message:pinned pushed to both' }, '404': { description: 'Message not found' } },
      },
    },
    '/chat/conversations/{id}/unpin': {
      put: {
        tags: ['chat'],
        summary: 'Unpin a message',
        operationId: 'unpinMessage',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['messageId'], properties: { messageId: { type: 'integer', minimum: 1 } } } } },
        },
        responses: { '200': { description: 'Unpinned' }, '404': { description: 'Message not found' } },
      },
    },
    '/chat/attachments/{id}': {
      get: {
        tags: ['chat'],
        summary: 'Download an attachment — participants only, file streamed inline',
        operationId: 'downloadChatAttachment',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        responses: { '200': { description: 'File bytes with Content-Type/Content-Disposition' }, '404': { description: 'Attachment not found' } },
      },
    },
    '/chat/conversations/{id}/read': {
      post: {
        tags: ['chat'],
        summary: 'Mark messages read up to messageId (default: latest)',
        operationId: 'markConversationRead',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        requestBody: {
          content: { 'application/json': { schema: { type: 'object', properties: { messageId: { type: 'integer' } } } } },
        },
        responses: { '200': { description: '{ receipt }' } },
      },
    },
    '/chat/messages/{id}': {
      patch: {
        tags: ['chat'],
        summary: 'Edit own text message (media/call/system kinds cannot be edited)',
        operationId: 'editMessage',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['text'], properties: { text: { type: 'string', maxLength: 2000 } } } } },
        },
        responses: { '200': { description: '{ message } with editedAt set; message:edited pushed to both' }, '403': { description: 'Not your message' }, '404': { description: 'Message not found' } },
      },
      delete: {
        tags: ['chat'],
        summary: 'Delete a message for me only (soft delete)',
        operationId: 'deleteMessageForMe',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        responses: { '200': { description: 'Deleted for me' }, '404': { description: 'Message not found' } },
      },
    },
    '/chat/messages/{id}/all': {
      delete: {
        tags: ['chat'],
        summary: 'Delete a message for everyone — sender only, leaves a tombstone',
        operationId: 'deleteMessageForEveryone',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        responses: { '200': { description: 'Deleted for all; message:deleted {forAll:true} pushed to both' }, '403': { description: 'Not your message' }, '404': { description: 'Message not found' } },
      },
    },
    '/chat/messages/{id}/reaction': {
      put: {
        tags: ['chat'],
        summary: 'Set/change my emoji reaction (one per user per message)',
        operationId: 'setReaction',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['emoji'], properties: { emoji: { type: 'string', maxLength: 16 } } } } },
        },
        responses: { '200': { description: '{ messageId, userId, emoji }; message:reaction pushed to both' }, '404': { description: 'Message not found' } },
      },
      delete: {
        tags: ['chat'],
        summary: 'Remove my reaction',
        operationId: 'removeReaction',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        responses: { '200': { description: 'Reaction removed' }, '404': { description: 'Message not found' } },
      },
    },
    '/chat/unread-count': {
      get: {
        tags: ['chat'],
        summary: 'Total unread messages (header badge)',
        operationId: 'chatUnreadCount',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: '{ unreadTotal }' } },
      },
    },
    '/chat/blocks': {
      get: {
        tags: ['chat'],
        summary: 'Members I blocked',
        operationId: 'listBlocks',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: '{ blocked }' } },
      },
      post: {
        tags: ['chat'],
        summary: 'Block a member (stops chat + calls both ways)',
        operationId: 'blockUser',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { type: 'object', required: ['userId'], properties: { userId: { type: 'integer', minimum: 1 } } },
            },
          },
        },
        responses: { '201': { description: 'Blocked' } },
      },
    },
    '/chat/blocks/{userId}': {
      delete: {
        tags: ['chat'],
        summary: 'Unblock a member',
        operationId: 'unblockUser',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'userId', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        responses: { '200': { description: 'Unblocked' } },
      },
    },
    // ---- calls ----
    '/calls/ice-servers': {
      get: {
        tags: ['video-calls'],
        summary: 'ICE servers for RTCPeerConnection — Google STUN + TURN from env',
        operationId: 'getIceServers',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: '{ iceServers: [{ urls, username?, credential? }] }' } },
      },
    },
    '/calls/history': {
      get: {
        tags: ['video-calls'],
        summary: 'My call history (cursor, newest first; also GET /calls)',
        operationId: 'callHistory',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'before', in: 'query', schema: { type: 'integer', minimum: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 30 } },
        ],
        responses: { '200': { description: '{ calls, nextCursor }' } },
      },
    },
    // ---- friends ----
    '/friends': {
      get: {
        tags: ['friends'],
        summary: 'My friends (private to the owner), A→Z, with live online flag',
        operationId: 'listFriends',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'q', in: 'query', schema: { type: 'string', maxLength: 100 }, description: 'Name/username contains' },
          { name: 'online', in: 'query', schema: { type: 'string', enum: ['true', 'false'] } },
          { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
        ],
        responses: {
          '200': { description: '{ friends: FriendListItem[], page, limit, total, totalPages }' },
          '401': { description: 'Missing or invalid token' },
        },
      },
    },
    '/friends/counts': {
      get: {
        tags: ['friends'],
        summary: 'Badge counts',
        operationId: 'friendCounts',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: '{ friends, incomingRequests, outgoingRequests, unseenRequests }' } },
      },
    },
    '/friends/status/{userId}': {
      get: {
        tags: ['friends'],
        summary: 'My relation to a user (profile button)',
        operationId: 'friendStatus',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'userId', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        responses: {
          '200': {
            description:
              '{ userId, status: none|friends|request_sent|request_received|blocked|unavailable|self, requestId, friendsSince, mutualFriends }',
          },
          '404': { description: 'User not found' },
        },
      },
    },
    '/friends/mutual/{userId}': {
      get: {
        tags: ['friends'],
        summary: 'Mutual friends count with a user',
        operationId: 'friendMutual',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'userId', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        responses: { '200': { description: '{ userId, mutualFriends }' } },
      },
    },
    '/friends/{userId}': {
      delete: {
        tags: ['friends'],
        summary: 'Unfriend (both sides, idempotent)',
        operationId: 'unfriend',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'userId', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        responses: { '200': { description: '{ status: "none", removed }' } },
      },
    },
    '/friends/requests': {
      post: {
        tags: ['friends'],
        summary: 'Send a friend request (auto-accepts when they already asked you)',
        operationId: 'sendFriendRequest',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { type: 'object', required: ['userId'], properties: { userId: { type: 'integer', minimum: 1 } } },
            },
          },
        },
        responses: {
          '201': { description: '{ status: "request_sent", autoAccepted: false, request, friend: null }' },
          '200': { description: '{ status: "friends", autoAccepted: true, request: null, friend }' },
          '400': { description: 'Self request / validation' },
          '403': { description: 'FRIEND_REQUEST_NOT_ALLOWED (block either way, or admin account)' },
          '404': { description: 'User not found' },
          '409': { description: 'ALREADY_FRIENDS or FRIEND_REQUEST_EXISTS' },
          '429': { description: 'FRIEND_REQUEST_COOLDOWN — details.retryAt' },
        },
      },
    },
    '/friends/requests/incoming': {
      get: {
        tags: ['friends'],
        summary: 'Pending requests sent to me (newest first)',
        operationId: 'incomingFriendRequests',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
        ],
        responses: { '200': { description: '{ requests: [{ id, user, createdAt, seen }], page, limit, total, totalPages }' } },
      },
    },
    '/friends/requests/outgoing': {
      get: {
        tags: ['friends'],
        summary: 'Pending requests I sent (newest first)',
        operationId: 'outgoingFriendRequests',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
        ],
        responses: { '200': { description: '{ requests: [{ id, user, createdAt, seen }], page, limit, total, totalPages }' } },
      },
    },
    '/friends/requests/seen': {
      post: {
        tags: ['friends'],
        summary: 'Mark all incoming requests as seen (clears the badge)',
        operationId: 'markFriendRequestsSeen',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: '{ updated }' } },
      },
    },
    '/friends/requests/{userId}/accept': {
      post: {
        tags: ['friends'],
        summary: 'Accept the pending request FROM userId (recipient only)',
        operationId: 'acceptFriendRequest',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'userId', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        responses: { '200': { description: '{ status: "friends", friend }' }, '404': { description: 'No pending request' } },
      },
    },
    '/friends/requests/{userId}/decline': {
      post: {
        tags: ['friends'],
        summary: 'Decline the pending request FROM userId (recipient only)',
        operationId: 'declineFriendRequest',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'userId', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        responses: { '200': { description: '{ status: "none", requestId }' }, '404': { description: 'No pending request' } },
      },
    },
    '/friends/requests/{userId}': {
      delete: {
        tags: ['friends'],
        summary: 'Cancel my pending request TO userId (sender only)',
        operationId: 'cancelFriendRequest',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'userId', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        responses: { '200': { description: '{ status: "none", requestId }' }, '404': { description: 'No pending request' } },
      },
    },
    // ---- notifications ----
    '/notifications': {
      get: {
        tags: ['notifications'],
        summary: 'In-app bell feed (newest first). Pass after=<id> to catch up after reconnect.',
        operationId: 'listNotifications',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50, default: 30 } },
          { name: 'after', in: 'query', schema: { type: 'integer', minimum: 1 } },
        ],
        responses: {
          '200': {
            description:
              '{ notifications, unreadCount, page, limit, total, totalPages }. Each item: { id, userId, actorId, kind, title, body, href, entityType, entityId, readAt, createdAt }',
          },
        },
      },
    },
    '/notifications/unread-count': {
      get: {
        tags: ['notifications'],
        summary: 'Unread bell badge',
        operationId: 'notificationUnreadCount',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: '{ unreadCount }' } },
      },
    },
    '/notifications/read-all': {
      post: {
        tags: ['notifications'],
        summary: 'Mark every notice as read',
        operationId: 'markAllNotificationsRead',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: '{ updated }' } },
      },
    },
    '/notifications/{id}/read': {
      post: {
        tags: ['notifications'],
        summary: 'Mark one notice as read',
        operationId: 'markNotificationRead',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
        responses: {
          '200': { description: '{ notification }' },
          '404': { description: 'Notification not found' },
        },
      },
    },

    // ---- presence ----
    '/presence': {
      get: {
        tags: ['presence'],
        summary: 'Online / last seen for connected members (?userIds=1,2,3)',
        operationId: 'getPresence',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'userIds', in: 'query', required: true, schema: { type: 'string', example: '12,25' } }],
        responses: { '200': { description: '{ statuses: [{ userId, online, lastSeenAt }] }' } },
      },
    },

    // ---- admin (back-office; every route requires role "admin") ----
    '/admin/stats': {
      get: {
        tags: ['admin'],
        summary:
          'Dashboard counters — members by status, new in 30 days, online now, posts + open reports, contact inbox.',
        operationId: 'adminStats',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description:
              '{ members: { total, active, suspended, deleted, pending, newLast30Days, onlineNow }, posts: { total, reported }, contactMessages: { unread, total } }',
          },
          '403': { description: 'Not an admin' },
        },
      },
    },
    '/admin/members': {
      get: {
        tags: ['admin'],
        summary:
          'Member search/list for the admin panel. Filters: ?q (name/email), ?status=active|suspended|deleted|pending, ?role=member|guide|admin. Paginated.',
        operationId: 'adminListMembers',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'q', in: 'query', schema: { type: 'string', maxLength: 100 } },
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['active', 'suspended', 'deleted', 'pending'] } },
          { name: 'role', in: 'query', schema: { type: 'string', enum: ['member', 'guide', 'admin'] } },
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20, maximum: 50 } },
        ],
        responses: {
          '200': {
            description:
              '{ members: [{ id, firstName, lastName, email, sex, age, role, country, profileImage, online, status, registeredAt, lastLoginAt }], page, limit, total, totalPages }',
          },
          '403': { description: 'Not an admin' },
        },
      },
    },
    '/admin/members/{id}': {
      get: {
        tags: ['admin'],
        summary:
          'Full member detail: list fields + registeredIp, activatedAt, post/comment counts and the admin action audit log.',
        operationId: 'adminGetMember',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: {
          '200': { description: 'AdminMemberDetail' },
          '404': { description: 'Member not found' },
        },
      },
    },
    '/admin/interests': {
      get: {
        tags: ['admin'],
        summary:
          'Member-wise list of saved free-text interests for moderation — only members who have at least one interest. ?q searches member name/email or interest text. Paginated.',
        operationId: 'adminListMemberInterests',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'q', in: 'query', schema: { type: 'string', maxLength: 100 } },
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20, maximum: 50 } },
        ],
        responses: {
          '200': {
            description:
              '{ members: [{ member: { id, firstName, lastName, email, profileImage }, interests: [{ id, text, createdAt }] }], page, limit, total, totalPages }',
          },
          '403': { description: 'Not an admin' },
        },
      },
    },
    '/admin/interests/{id}': {
      delete: {
        tags: ['admin'],
        summary:
          'Remove one interest from one member (e.g. a harmful entry) — other interests stay. Audited. POST /admin/interests/{id}/delete works on hosts that block DELETE.',
        operationId: 'adminDeleteInterest',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: {
          '200': { description: '{ deleted: true }' },
          '404': { description: 'Interest not found' },
        },
      },
    },
    '/admin/members/{id}/suspend': {
      post: {
        tags: ['admin'],
        summary:
          'Suspend a member — login then returns "Your account has been suspended by admin"; all refresh tokens revoked; existing access tokens rejected on next request.',
        operationId: 'adminSuspendMember',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: {
          '200': { description: '{ member: AdminMemberDetail, changed: true|false }' },
          '400': { description: 'Cannot suspend your own account' },
          '404': { description: 'Member not found' },
          '409': { description: 'Last admin cannot be suspended' },
        },
      },
    },
    '/admin/members/{id}/unsuspend': {
      post: {
        tags: ['admin'],
        summary: 'Lift a suspension.',
        operationId: 'adminUnsuspendMember',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { '200': { description: '{ member, changed }' }, '404': { description: 'Not found' } },
      },
    },
    '/admin/members/{id}/delete': {
      post: {
        tags: ['admin'],
        summary:
          'Soft delete (legacy isdel parity) — hidden everywhere, login blocked, refresh tokens revoked. Data is kept; use restore to undo.',
        operationId: 'adminDeleteMember',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: {
          '200': { description: '{ member, changed }' },
          '400': { description: 'Cannot delete your own account' },
          '404': { description: 'Not found' },
          '409': { description: 'Last admin cannot be deleted' },
        },
      },
    },
    '/admin/members/{id}/restore': {
      post: {
        tags: ['admin'],
        summary: 'Undo a soft delete.',
        operationId: 'adminRestoreMember',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { '200': { description: '{ member, changed }' }, '404': { description: 'Not found' } },
      },
    },
    '/admin/members/{id}/activate': {
      post: {
        tags: ['admin'],
        summary: 'Manually activate a pending (unverified-email) account — legacy pending-member parity.',
        operationId: 'adminActivateMember',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { '200': { description: '{ member, changed }' }, '404': { description: 'Not found' } },
      },
    },
    '/admin/members/{id}/role': {
      put: {
        tags: ['admin'],
        summary:
          'Change a member role (member|guide|admin). This is how admins are created — never edit the DB by hand. Demoting/removing the last admin is refused; every change is written to admin_audit_log. POST alias available for hosts that block PUT.',
        operationId: 'adminSetMemberRole',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['role'],
                properties: { role: { type: 'string', enum: ['member', 'guide', 'admin'] } },
              },
            },
          },
        },
        responses: {
          '200': { description: '{ member, changed }' },
          '400': { description: 'Cannot change your own role' },
          '404': { description: 'Not found' },
          '409': { description: 'Last admin cannot be demoted' },
        },
      },
      post: {
        tags: ['admin'],
        summary: 'POST alias of PUT /members/{id}/role — use this when the host WAF blocks PUT.',
        operationId: 'adminSetMemberRolePost',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['role'],
                properties: { role: { type: 'string', enum: ['member', 'guide', 'admin'] } },
              },
            },
          },
        },
        responses: { '200': { description: '{ member, changed }' }, '404': { description: 'Not found' } },
      },
    },
    '/admin/contact-messages': {
      get: {
        tags: ['admin'],
        summary: 'Contact form inbox — ?unread=1 filters to unread only. Paginated.',
        operationId: 'adminListContactMessages',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'unread', in: 'query', schema: { type: 'boolean' } },
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20, maximum: 50 } },
        ],
        responses: {
          '200': {
            description:
              '{ messages: [{ id, name, email, subject, message, createdAt, readAt }], page, limit, total, totalPages }',
          },
        },
      },
    },
    '/admin/contact-messages/{id}/read': {
      post: {
        tags: ['admin'],
        summary: 'Mark a contact message read.',
        operationId: 'adminContactRead',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { '200': { description: '{ id, read: true }' }, '404': { description: 'Not found' } },
      },
    },
    '/admin/contact-messages/{id}/unread': {
      post: {
        tags: ['admin'],
        summary: 'Mark a contact message unread.',
        operationId: 'adminContactUnread',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { '200': { description: '{ id, read: false }' }, '404': { description: 'Not found' } },
      },
    },
    '/admin/contact-messages/{id}': {
      delete: {
        tags: ['admin'],
        summary:
          'Delete a contact message. POST /admin/contact-messages/{id}/delete is the alias for hosts that block DELETE.',
        operationId: 'adminContactDelete',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { '200': { description: '{ deleted: true }' }, '404': { description: 'Not found' } },
      },
    },
    '/admin/reports': {
      get: {
        tags: ['admin'],
        summary:
          'Post report queue — ?status=open|reviewed|dismissed|actioned, ?type=post (comment reports do not exist yet; type=comment returns an empty page). Paginated.',
        operationId: 'adminListReports',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'type', in: 'query', schema: { type: 'string', enum: ['post', 'comment'] } },
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['open', 'reviewed', 'dismissed', 'actioned'] } },
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20, maximum: 50 } },
        ],
        responses: {
          '200': {
            description:
              '{ reports: [{ id, postId, reason, note, status, reporter: { id, firstName, lastName }, post: { id, userId, title, excerpt }, createdAt }], page, limit, total, totalPages }',
          },
        },
      },
    },
    '/admin/reports/{id}/resolve': {
      post: {
        tags: ['admin'],
        summary:
          'Resolve a report — "dismiss" closes it untouched; "remove_content" deletes the reported post then closes it as actioned.',
        operationId: 'adminResolveReport',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['action'],
                properties: { action: { type: 'string', enum: ['dismiss', 'remove_content'] } },
              },
            },
          },
        },
        responses: { '200': { description: '{ report }' }, '404': { description: 'Report not found' } },
      },
    },
    '/admin/posts': {
      get: {
        tags: ['admin'],
        summary:
          'List posts authored by ANY admin account (the posts manager). Same Post shape and pagination as GET /posts; admin visibility bypass means private admin posts appear too.',
        operationId: 'adminListPosts',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50, default: 10 } },
          { name: 'type', in: 'query', schema: { type: 'string', enum: ['story', 'status'] } },
          { name: 'source', in: 'query', schema: { type: 'string', enum: ['app', 'legacy', 'admin'] } },
        ],
        responses: {
          '200': { description: 'Page of posts', content: { 'application/json': { schema: { $ref: '#/components/schemas/PostListResponse' } } } },
          '401': { description: 'Missing or invalid token' },
          '403': { description: 'Admins only' },
        },
      },
      post: {
        tags: ['admin'],
        summary:
          'Admin Posts API — create a story or status post as the admin (identical contract to POST /posts: JSON, or multipart with a `post` JSON field plus an `image` OR `video` file). Stored under the admin account and marked source="admin".',
        operationId: 'adminCreatePost',
        security: [{ bearerAuth: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/PostCreateRequest' } }, 'multipart/form-data': { schema: { type: 'object', required: ['post'], properties: { post: { type: 'string', description: 'PostCreateRequest as a JSON string' }, image: { type: 'string', format: 'binary', description: 'Optional image: JPG/PNG/GIF/WebP, max 15 MB' }, video: { type: 'string', format: 'binary', description: 'Optional video: MP4/MOV/WebM, max 200 MB (send image OR video, not both)' } } } } } },
        responses: {
          '201': { description: 'Post created — source is "admin", mediaType is image or video', content: { 'application/json': { schema: { $ref: '#/components/schemas/PostResponse' } } } },
          '400': { description: 'Validation failed (same rules as POST /posts)' },
          '401': { description: 'Missing or invalid token' },
          '403': { description: 'Admins only' },
          '413': { description: 'Image larger than 15 MB / video larger than 200 MB' },
          '415': { description: 'Not a valid image (JPG/PNG/GIF/WebP) or video (MP4/MOV/WebM)' },
        },
      },
    },
    '/admin/posts/{id}': {
      delete: {
        tags: ['admin'],
        summary:
          'Remove any post (same rules as member delete + stored media cleanup). POST /admin/posts/{id}/delete is the alias for hosts that block DELETE.',
        operationId: 'adminDeletePost',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { '200': { description: '{ deleted: true }' }, '404': { description: 'Post not found' } },
      },
    },
    '/admin/emails': {
      get: {
        tags: ['admin'],
        summary:
          'Member email picker for bulk mail — active, non-deleted, non-suspended accounts only, searchable by email/name. Legacy wt/emails.php list.',
        operationId: 'adminListEmails',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'q', in: 'query', schema: { type: 'string', maxLength: 100 }, description: 'Matches email, first name or last name' },
          { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50, default: 20 } },
        ],
        responses: {
          '200': { description: 'emails: [{ id, email, firstName, lastName }] + page/limit/total/totalPages' },
          '401': { description: 'Missing or invalid token' },
          '403': { description: 'Admins only' },
        },
      },
    },
    '/admin/mail': {
      post: {
        tags: ['admin'],
        summary:
          'Bulk mail — legacy wt/send-bulk-email.php. Send one HTML message to "all" active members or an explicit recipient list. Body HTML is sanitized (scripts/iframes stripped) then wrapped in the simple table shell; per-recipient send — one failure never aborts the batch.',
        operationId: 'adminSendBulkMail',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['to', 'subject', 'message'],
                properties: {
                  to: {
                    oneOf: [
                      { type: 'string', enum: ['all'] },
                      { type: 'array', items: { type: 'string', format: 'email' }, minItems: 1, maxItems: 2000 },
                    ],
                    description: '"all" = every active member email, or an explicit address list',
                  },
                  subject: { type: 'string', minLength: 1, maxLength: 200 },
                  message: { type: 'string', minLength: 1, maxLength: 100000, description: 'HTML body' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: '{ requested, sent, failed, failures: [{ email, error }] }' },
          '400': { description: 'Validation failed or no valid recipients' },
          '401': { description: 'Missing or invalid token' },
          '403': { description: 'Admins only' },
        },
      },
    },
    '/content/site': {
      get: {
        tags: ['content'],
        summary:
          'Public site settings — introVideoUrl (sticky "Play Video" button; null = frontend bundled fallback).',
        operationId: 'getSiteSettings',
        responses: {
          '200': { description: '{ settings: { introVideoUrl: string|null } }' },
        },
      },
    },
    '/admin/traits': {
      get: {
        tags: ['admin'],
        summary: 'All profile traits incl. inactive — the admin manager list (active-only subset feeds GET /reference/options).',
        operationId: 'adminListTraits',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': { description: 'traits: [{ id, value, label, sortOrder, active }]' },
          '401': { description: 'Missing or invalid token' },
          '403': { description: 'Admins only' },
        },
      },
      post: {
        tags: ['admin'],
        summary: 'Create a trait. value is optional — auto-slugified from the label (e.g. "Pet Lover" → pet_lover).',
        operationId: 'adminCreateTrait',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['label'],
                properties: {
                  label: { type: 'string', minLength: 1, maxLength: 120 },
                  value: { type: 'string', pattern: '^[a-z0-9]+(_[a-z0-9]+)*$', maxLength: 80 },
                  sortOrder: { type: 'integer', minimum: 0 },
                  active: { type: 'boolean' },
                },
              },
            },
          },
        },
        responses: {
          '201': { description: 'The created trait' },
          '409': { description: 'Value already exists' },
        },
      },
    },
    '/admin/traits/{id}': {
      put: {
        tags: ['admin'],
        summary: 'Update a trait label/value/sortOrder/active. POST /admin/traits/{id} is the alias for hosts that block PUT.',
        operationId: 'adminUpdateTrait',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        requestBody: {
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  label: { type: 'string', minLength: 1, maxLength: 120 },
                  value: { type: 'string', pattern: '^[a-z0-9]+(_[a-z0-9]+)*$', maxLength: 80 },
                  sortOrder: { type: 'integer', minimum: 0 },
                  active: { type: 'boolean' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Updated trait' }, '404': { description: 'Not found' }, '409': { description: 'Value already exists' } },
      },
      delete: {
        tags: ['admin'],
        summary: 'Delete a trait. POST /admin/traits/{id}/delete is the alias. Members keep stored values; labels fall back to humanized text.',
        operationId: 'adminDeleteTrait',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { '200': { description: '{ deleted: true }' }, '404': { description: 'Not found' } },
      },
    },
    '/admin/site-settings': {
      get: {
        tags: ['admin'],
        summary: 'Read site settings (same payload as GET /content/site).',
        operationId: 'adminGetSiteSettings',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: '{ settings: { introVideoUrl } }' } },
      },
      put: {
        tags: ['admin'],
        summary: 'Update site settings — null clears a key, omitted keys stay untouched. POST alias for hosts that block PUT.',
        operationId: 'adminUpdateSiteSettings',
        security: [{ bearerAuth: [] }],
        requestBody: {
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  introVideoUrl: { type: ['string', 'null'], maxLength: 500 },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Updated settings' } },
      },
    },
    '/admin/site-settings/video': {
      post: {
        tags: ['admin'],
        summary: 'Upload the sticky-button intro video — multipart `video` field, MP4/MOV/WebM ≤200 MB, signature-checked. Sets intro_video_url to the stored file.',
        operationId: 'adminUploadIntroVideo',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'multipart/form-data': {
              schema: { type: 'object', properties: { video: { type: 'string', format: 'binary' } } },
            },
          },
        },
        responses: {
          '200': { description: 'Updated settings with the new introVideoUrl' },
          '400': { description: 'No file attached or not a video' },
          '413': { description: 'Video > 200 MB' },
          '415': { description: 'Not a valid MP4/MOV/WebM' },
        },
      },
    },
    '/admin/comments/{id}': {
      delete: {
        tags: ['admin'],
        summary:
          'Remove any comment (top-level with replies is tombstoned, same as member rules). POST /admin/comments/{id}/delete is the alias for hosts that block DELETE.',
        operationId: 'adminDeleteComment',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { '200': { description: '{ deleted: true }' }, '404': { description: 'Comment not found' } },
      },
    },
    '/admin/content/pages': {
      get: {
        tags: ['admin'],
        summary:
          'List CMS pages (published + drafts) with q (slug/title) and published filters. Legacy /wt/node.php content list.',
        operationId: 'adminListContentPages',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'q', in: 'query', schema: { type: 'string', maxLength: 100 } },
          { name: 'published', in: 'query', schema: { type: 'boolean' } },
          { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50, default: 20 } },
        ],
        responses: {
          '200': {
            description:
              'pages: [{ id, slug, title, published, viewCount, updatedAt }] + page/limit/total/totalPages (bodies omitted — fetch by id)',
          },
          '401': { description: 'Missing or invalid access token' },
          '403': { description: 'Admin role required' },
        },
      },
      post: {
        tags: ['admin'],
        summary: 'Create a CMS page; bodyHtml is sanitized server-side before storing.',
        operationId: 'adminCreateContentPage',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/ContentPageRequest' } },
          },
        },
        responses: {
          '201': {
            description: 'Created page',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/ContentPageResponse' } },
            },
          },
          '400': { description: 'Validation failed' },
          '401': { description: 'Missing or invalid access token' },
          '403': { description: 'Admin role required' },
          '409': { description: 'Slug already in use' },
        },
      },
    },
    '/admin/content/pages/{id}': {
      get: {
        tags: ['admin'],
        summary: 'Full CMS page record for editing (includes bodyHtml).',
        operationId: 'adminGetContentPage',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: {
          '200': {
            description: 'Page record',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/ContentPageResponse' } },
            },
          },
          '404': { description: 'Page not found' },
        },
      },
      put: {
        tags: ['admin'],
        summary:
          'Update any of slug/title/bodyHtml/published (partial). bodyHtml is re-sanitized. POST /admin/content/pages/{id} is the alias for hosts that block PUT.',
        operationId: 'adminUpdateContentPage',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/ContentPageUpdateRequest' } },
          },
        },
        responses: {
          '200': {
            description: 'Updated page',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/ContentPageResponse' } },
            },
          },
          '400': { description: 'Validation failed or empty update' },
          '404': { description: 'Page not found' },
          '409': { description: 'Slug already in use' },
        },
      },
      delete: {
        tags: ['admin'],
        summary:
          'Delete a CMS page. POST /admin/content/pages/{id}/delete is the alias for hosts that block DELETE.',
        operationId: 'adminDeleteContentPage',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: {
          '200': { description: '{ deleted: true }' },
          '404': { description: 'Page not found' },
        },
      },
    },
    '/admin/content/pages/{id}/publish': {
      post: {
        tags: ['admin'],
        summary: 'Publish a page — becomes visible on the public /content/pages endpoints.',
        operationId: 'adminPublishContentPage',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: {
          '200': { description: '{ page, changed }' },
          '404': { description: 'Page not found' },
        },
      },
    },
    '/admin/content/pages/{id}/unpublish': {
      post: {
        tags: ['admin'],
        summary: 'Unpublish a page — public endpoints return 404 until re-published.',
        operationId: 'adminUnpublishContentPage',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: {
          '200': { description: '{ page, changed }' },
          '404': { description: 'Page not found' },
        },
      },
    },
  },
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    },
    schemas: {
      RegisterRequest: {
        type: 'object',
        description: 'Creates a member account; any submitted role field is ignored.',
        required: [
          'firstName',
          'lastName',
          'email',
          'confirmEmail',
          'password',
          'sex',
          'dob',
          'countryCode',
        ],
        properties: {
          firstName: { type: 'string', minLength: 2, maxLength: 30 },
          lastName: { type: 'string', minLength: 2, maxLength: 30 },
          email: { type: 'string', format: 'email' },
          confirmEmail: { type: 'string', format: 'email' },
          password: { type: 'string', minLength: 8, maxLength: 72 },
          sex: { type: 'string', enum: ['male', 'female'] },
          dob: { type: 'string', format: 'date', description: 'YYYY-MM-DD, must be 18+' },
          countryCode: { type: 'string', minLength: 2, maxLength: 2, example: 'IN' },
          captchaToken: { type: 'string' },
        },
      },
      LoginRequest: {
        type: 'object',
        required: ['email', 'password'],
        properties: {
          email: { type: 'string', format: 'email' },
          password: { type: 'string' },
        },
      },
      EmailRequest: {
        type: 'object',
        required: ['email'],
        properties: { email: { type: 'string', format: 'email' } },
      },
      RefreshRequest: {
        type: 'object',
        required: ['refreshToken'],
        properties: { refreshToken: { type: 'string' } },
      },
      ResetPasswordRequest: {
        type: 'object',
        required: ['token', 'password'],
        properties: {
          token: { type: 'string' },
          password: { type: 'string', minLength: 8, maxLength: 72 },
        },
      },
      ChangePasswordRequest: {
        type: 'object',
        required: ['email', 'currentPassword', 'newPassword', 'confirmPassword'],
        properties: {
          email: { type: 'string', format: 'email', description: 'Account email (may be updated)' },
          currentPassword: { type: 'string', minLength: 1 },
          newPassword: { type: 'string', minLength: 8, maxLength: 72 },
          confirmPassword: { type: 'string', minLength: 1, description: 'Must equal newPassword' },
        },
      },
      LocationInput: {
        type: 'object',
        properties: {
          countryCode: { type: 'string', minLength: 2, maxLength: 2, nullable: true, example: 'US' },
          stateId: { type: 'integer', nullable: true, description: 'country_states.sta_id — must belong to the country' },
          city: { type: 'string', maxLength: 500, nullable: true },
          zip: { type: 'string', maxLength: 10, nullable: true },
          timezone: { type: 'string', maxLength: 50, nullable: true },
        },
      },
      PersonalInput: {
        type: 'object',
        required: ['firstName', 'lastName'],
        properties: {
          firstName: { type: 'string', minLength: 2, maxLength: 30 },
          lastName: { type: 'string', minLength: 2, maxLength: 30 },
          sex: { type: 'string', enum: ['male', 'female'], nullable: true },
          dob: { type: 'string', format: 'date', nullable: true, description: 'YYYY-MM-DD, 18+ only' },
          countryOfBirth: { type: 'string', minLength: 2, maxLength: 2, nullable: true },
          raceId: { type: 'integer', nullable: true },
          religionId: { type: 'integer', minimum: 1, maximum: 7, nullable: true, description: '7 = Other → otherReligion required' },
          otherReligion: { type: 'string', maxLength: 200, nullable: true },
          heightId: { type: 'integer', nullable: true },
          maritalStatus: {
            type: 'string',
            enum: ['available', 'seeing_someone', 'complicated', 'single', 'married', 'separated', 'divorced', 'widowed', 'offline'],
          },
          educationId: { type: 'integer', nullable: true },
          languages: { type: 'string', maxLength: 500, nullable: true },
          traits: {
            type: 'array',
            maxItems: 10,
            items: { type: 'string', minLength: 1, maxLength: 60 },
            description:
              'Preset values (non_smoker, vegetarian, tourist_guide) and/or custom trait labels — no commas, not numeric-only',
          },
          interests: {
            type: 'array',
            maxItems: 15,
            items: { type: 'string', minLength: 2, maxLength: 150 },
            description:
              'Free-text interests ("I want to learn French") — full replacement of the member\'s list; case-insensitive duplicates are merged',
          },
          nationalities: { type: 'array', maxItems: 5, items: { type: 'string', minLength: 2, maxLength: 2 } },
          lookingToMeet: { type: 'string', enum: ['man', 'woman', 'man_or_woman', 'other'], nullable: true },
          lookingToMeetOther: { type: 'string', maxLength: 50, nullable: true, description: "Required when lookingToMeet = 'other'" },
          writeSomething: { type: 'string', nullable: true },
          about: { type: 'string', nullable: true },
          zodiac: {
            type: 'object',
            nullable: true,
            required: ['chinese', 'roman'],
            properties: {
              chinese: {
                type: 'string',
                enum: ['Ox', 'Rat', 'Pig', 'Dog', 'Rooster', 'Monkey', 'Sheep', 'Horse', 'Snake', 'Dragon', 'Rabbit', 'Tiger'],
              },
              roman: {
                type: 'string',
                enum: ['Capricorn', 'Aquarius', 'Pisces', 'Aries', 'Taurus', 'Gemini', 'Cancer', 'Leo', 'Virgo', 'Libra', 'Scorpio', 'Sagittarius'],
              },
            },
            description: 'Member-picked zodiac override — null restores the dob-derived pair; absent leaves the stored value untouched',
          },
        },
      },
      UpdateProfileRequest: {
        type: 'object',
        properties: {
          personal: { $ref: '#/components/schemas/PersonalInput' },
          location: {
            type: 'object',
            properties: {
              primary: { $ref: '#/components/schemas/LocationInput' },
              secondary: { $ref: '#/components/schemas/LocationInput' },
            },
          },
          visitedCountries: {
            type: 'array',
            description: 'Full replacement of the visited list',
            items: {
              type: 'object',
              required: ['countryCode', 'stateIds'],
              properties: {
                countryCode: { type: 'string', minLength: 2, maxLength: 2 },
                stateIds: { type: 'array', items: { type: 'integer' } },
              },
            },
          },
          visitingCountries: {
            type: 'array',
            maxItems: 1,
            description: 'Currently visiting — a single ISO country code; [] clears the selection',
            items: { type: 'string', minLength: 2, maxLength: 2 },
          },
          planningCountries: {
            type: 'array',
            maxItems: 2,
            description: 'Planning to visit — up to two ISO country codes; [] clears the selection',
            items: { type: 'string', minLength: 2, maxLength: 2 },
          },
          removeProfileImage: {
            type: 'boolean',
            description: 'Clears the profile photo (user.profile_img)',
          },
          removeCoverImage: {
            type: 'boolean',
            description: 'Clears the cover/avatar image (user.img)',
          },
          removeBackgroundMusic: {
            type: 'boolean',
            description: 'Clears the profile background music (user.bg_music)',
          },
        },
      },
      ProfileResponse: {
        type: 'object',
        description: 'Saved member profile with resolved names and computed age',
      },
      AuthResponse: {
        type: 'object',
        required: ['success', 'data', 'meta'],
        properties: {
          success: { type: 'boolean', const: true },
          data: {
            type: 'object',
            properties: {
              user: {
                type: 'object',
                properties: {
                  id: { type: 'integer' },
                  email: { type: 'string' },
                  firstName: { type: 'string' },
                  lastName: { type: 'string' },
                  role: { type: 'string', enum: ['member', 'guide', 'admin'] },
                  status: { type: 'string', enum: ['pending', 'active', 'suspended', 'deleted'] },
                },
              },
              tokens: {
                type: 'object',
                properties: {
                  accessToken: { type: 'string' },
                  refreshToken: { type: 'string' },
                  accessTokenExpiresIn: {
                    type: ['integer', 'null'],
                    description: 'Seconds until expiry — null when tokens do not expire',
                  },
                },
              },
            },
          },
          meta: { $ref: '#/components/schemas/ResponseMeta' },
        },
      },
      PostCreateRequest: {
        type: 'object',
        required: ['description'],
        description:
          'type story (default): title + publishedDate required, description ≤ 20000. type status: title optional, description ≤ 5000, publishedDate defaults to today. imageUrl strings are rejected — upload the file.',
        properties: {
          type: { type: 'string', enum: ['story', 'status'], default: 'story' },
          visibility: { type: 'string', enum: ['public', 'friends', 'private'], default: 'public' },
          title: { type: ['string', 'null'], maxLength: 300, example: 'My Madurai temple tour' },
          description: { type: 'string', maxLength: 20000 },
          publishedDate: { type: 'string', format: 'date', example: '2026-11-19' },
        },
      },
      PostUpdateRequest: {
        type: 'object',
        description: 'Every field optional; type cannot change. A story cannot set title to null.',
        properties: {
          visibility: { type: 'string', enum: ['public', 'friends', 'private'] },
          title: { type: ['string', 'null'], maxLength: 300 },
          description: { type: 'string', maxLength: 20000 },
          publishedDate: { type: 'string', format: 'date' },
          imageUrl: { type: 'null', description: 'null removes the image' },
        },
      },
      CommentCreateRequest: {
        type: 'object',
        required: ['comment'],
        properties: {
          comment: { type: 'string', maxLength: 2000 },
          parentId: { type: 'integer', description: 'Reply to this comment' },
        },
      },
      CommentUpdateRequest: {
        type: 'object',
        required: ['comment'],
        properties: { comment: { type: 'string', maxLength: 2000 } },
      },
      PostReportRequest: {
        type: 'object',
        required: ['reason'],
        properties: {
          reason: {
            type: 'string',
            enum: ['spam', 'harassment', 'hate', 'nudity', 'violence', 'scam', 'misinformation', 'other'],
          },
          note: { type: ['string', 'null'], maxLength: 500 },
        },
      },
      PostReportStatusRequest: {
        type: 'object',
        required: ['status'],
        properties: { status: { type: 'string', enum: ['open', 'reviewed', 'dismissed', 'actioned'] } },
      },
      PostAuthor: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          firstName: { type: ['string', 'null'] },
          lastName: { type: ['string', 'null'] },
          username: { type: ['string', 'null'] },
          role: { type: 'string', enum: ['member', 'guide', 'admin'] },
          profileImage: { type: ['string', 'null'] },
        },
      },
      Post: {
        type: 'object',
        required: ['id', 'type', 'visibility', 'description', 'readingTimeMin', 'publishedDate', 'author'],
        properties: {
          id: { type: 'integer' },
          type: { type: 'string', enum: ['story', 'status'] },
          visibility: { type: 'string', enum: ['public', 'friends', 'private'] },
          source: { type: 'string', enum: ['app', 'legacy', 'admin'], description: 'Provenance — "admin" marks posts created by an admin account' },
          title: { type: ['string', 'null'], description: 'null for status posts without a title' },
          description: { type: 'string' },
          imageUrl: { type: ['string', 'null'], description: 'Media URL — image or video; see mediaType' },
          mediaType: { type: 'string', enum: ['image', 'video'], description: 'What imageUrl points at (image for posts without media)' },
          readingTimeMin: { type: 'integer', description: 'Auto-calculated estimate (~200 words/min)' },
          publishedDate: { type: 'string', format: 'date' },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
          author: { $ref: '#/components/schemas/PostAuthor' },
          commentCount: { type: 'integer' },
          likeCount: { type: 'integer' },
          isLiked: { type: 'boolean' },
          isSaved: { type: 'boolean' },
          isOwner: { type: 'boolean' },
        },
      },
      Comment: {
        type: 'object',
        required: ['id', 'postId', 'comment'],
        properties: {
          id: { type: 'integer' },
          postId: { type: 'integer' },
          parentId: { type: ['integer', 'null'] },
          comment: { type: 'string' },
          isDeleted: { type: 'boolean', description: 'Soft-deleted parent kept for its replies' },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
          author: {
            oneOf: [{ $ref: '#/components/schemas/PostAuthor' }, { type: 'null' }],
          },
          likeCount: { type: 'integer' },
          isLiked: { type: 'boolean' },
          replyCount: { type: 'integer' },
          replies: {
            type: 'array',
            items: { $ref: '#/components/schemas/Comment' },
            description: 'First replies (top-level comments in the list only)',
          },
        },
      },
      PostReport: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          postId: { type: 'integer' },
          reporterId: { type: 'integer' },
          reason: { type: 'string' },
          note: { type: ['string', 'null'] },
          status: { type: 'string', enum: ['open', 'reviewed', 'dismissed', 'actioned'] },
          reviewedBy: { type: ['integer', 'null'] },
          reviewedAt: { type: ['string', 'null'], format: 'date-time' },
          createdAt: { type: 'string', format: 'date-time' },
          reporter: { type: 'object' },
          post: { type: 'object' },
        },
      },
      LikeResponse: {
        type: 'object',
        required: ['success', 'data', 'meta'],
        properties: {
          success: { type: 'boolean', const: true },
          data: {
            type: 'object',
            properties: { isLiked: { type: 'boolean' }, likeCount: { type: 'integer' } },
          },
          meta: { $ref: '#/components/schemas/ResponseMeta' },
        },
      },
      PostResponse: {
        type: 'object',
        required: ['success', 'data', 'meta'],
        properties: {
          success: { type: 'boolean', const: true },
          data: { $ref: '#/components/schemas/Post' },
          meta: { $ref: '#/components/schemas/ResponseMeta' },
        },
      },
      PostListResponse: {
        type: 'object',
        required: ['success', 'data', 'meta'],
        properties: {
          success: { type: 'boolean', const: true },
          data: {
            type: 'object',
            properties: {
              posts: { type: 'array', items: { $ref: '#/components/schemas/Post' } },
              page: { type: 'integer' },
              limit: { type: 'integer' },
              total: { type: 'integer' },
              totalPages: { type: 'integer' },
            },
          },
          meta: { $ref: '#/components/schemas/ResponseMeta' },
        },
      },
      CommentResponse: {
        type: 'object',
        required: ['success', 'data', 'meta'],
        properties: {
          success: { type: 'boolean', const: true },
          data: { $ref: '#/components/schemas/Comment' },
          meta: { $ref: '#/components/schemas/ResponseMeta' },
        },
      },
      CommentListResponse: {
        type: 'object',
        required: ['success', 'data', 'meta'],
        properties: {
          success: { type: 'boolean', const: true },
          data: {
            type: 'object',
            properties: {
              comments: { type: 'array', items: { $ref: '#/components/schemas/Comment' } },
              page: { type: 'integer' },
              limit: { type: 'integer' },
              total: { type: 'integer' },
              totalPages: { type: 'integer' },
            },
          },
          meta: { $ref: '#/components/schemas/ResponseMeta' },
        },
      },
      ReplyListResponse: {
        type: 'object',
        required: ['success', 'data', 'meta'],
        properties: {
          success: { type: 'boolean', const: true },
          data: {
            type: 'object',
            properties: {
              replies: { type: 'array', items: { $ref: '#/components/schemas/Comment' } },
              page: { type: 'integer' },
              limit: { type: 'integer' },
              total: { type: 'integer' },
              totalPages: { type: 'integer' },
            },
          },
          meta: { $ref: '#/components/schemas/ResponseMeta' },
        },
      },
      PostReportResponse: {
        type: 'object',
        required: ['success', 'data', 'meta'],
        properties: {
          success: { type: 'boolean', const: true },
          data: { $ref: '#/components/schemas/PostReport' },
          meta: { $ref: '#/components/schemas/ResponseMeta' },
        },
      },
      PostReportListResponse: {
        type: 'object',
        required: ['success', 'data', 'meta'],
        properties: {
          success: { type: 'boolean', const: true },
          data: {
            type: 'object',
            properties: {
              reports: { type: 'array', items: { $ref: '#/components/schemas/PostReport' } },
              page: { type: 'integer' },
              limit: { type: 'integer' },
              total: { type: 'integer' },
              totalPages: { type: 'integer' },
            },
          },
          meta: { $ref: '#/components/schemas/ResponseMeta' },
        },
      },
      ConnectionCreateRequest: {
        type: 'object',
        description:
          'Exactly one of guideId (member invites guide) or memberId (guide invites member) is required',
        properties: {
          guideId: { type: 'integer', minimum: 1 },
          memberId: { type: 'integer', minimum: 1 },
        },
      },
      ConnectionParty: {
        type: 'object',
        required: ['id', 'firstName', 'lastName'],
        properties: {
          id: { type: 'integer' },
          firstName: { type: 'string' },
          lastName: { type: 'string' },
        },
      },
      Connection: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          member: { $ref: '#/components/schemas/ConnectionParty' },
          guide: { $ref: '#/components/schemas/ConnectionParty' },
          requesterUserId: { type: 'integer' },
          recipientUserId: { type: 'integer' },
          requesterRole: { type: 'string', enum: ['member', 'guide'] },
          status: { type: 'string', enum: ['pending', 'accepted', 'declined'] },
          requestedAt: { type: 'string', format: 'date-time' },
          respondedAt: { type: ['string', 'null'], format: 'date-time' },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
      ConnectionResponse: {
        type: 'object',
        required: ['success', 'data', 'meta'],
        properties: {
          success: { type: 'boolean', const: true },
          data: { $ref: '#/components/schemas/Connection' },
          meta: { $ref: '#/components/schemas/ResponseMeta' },
        },
      },
      ConnectionListResponse: {
        type: 'object',
        required: ['success', 'data', 'meta'],
        properties: {
          success: { type: 'boolean', const: true },
          data: {
            type: 'object',
            properties: {
              connections: { type: 'array', items: { $ref: '#/components/schemas/Connection' } },
              page: { type: 'integer' },
              limit: { type: 'integer' },
              total: { type: 'integer' },
              totalPages: { type: 'integer' },
            },
          },
          meta: { $ref: '#/components/schemas/ResponseMeta' },
        },
      },
      GuideBookingCreateRequest: {
        type: 'object',
        required: ['guideId', 'startDate', 'endDate'],
        properties: {
          guideId: { type: 'integer', minimum: 1, description: 'Published guide user id' },
          startDate: { type: 'string', format: 'date', example: '2027-01-10' },
          endDate: { type: 'string', format: 'date', example: '2027-01-12' },
          travelers: { type: 'integer', minimum: 1, maximum: 50, default: 1 },
          meetingPoint: { type: 'string', maxLength: 160, example: 'Ubud, Bali' },
          message: { type: 'string', maxLength: 2000 },
        },
      },
      GuideBooking: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          member: { $ref: '#/components/schemas/ConnectionParty' },
          guide: { $ref: '#/components/schemas/ConnectionParty' },
          memberId: { type: 'integer' },
          guideId: { type: 'integer' },
          startDate: { type: 'string', format: 'date' },
          endDate: { type: 'string', format: 'date' },
          travelers: { type: 'integer' },
          meetingPoint: { type: ['string', 'null'] },
          message: { type: ['string', 'null'] },
          status: { type: 'string', enum: ['pending', 'accepted', 'declined', 'cancelled'] },
          requestedAt: { type: 'string', format: 'date-time' },
          respondedAt: { type: ['string', 'null'], format: 'date-time' },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
      GuideBookingResponse: {
        type: 'object',
        required: ['success', 'data', 'meta'],
        properties: {
          success: { type: 'boolean', const: true },
          data: { $ref: '#/components/schemas/GuideBooking' },
          meta: { $ref: '#/components/schemas/ResponseMeta' },
        },
      },
      GuideBookingListResponse: {
        type: 'object',
        required: ['success', 'data', 'meta'],
        properties: {
          success: { type: 'boolean', const: true },
          data: {
            type: 'object',
            properties: {
              bookings: { type: 'array', items: { $ref: '#/components/schemas/GuideBooking' } },
              page: { type: 'integer' },
              limit: { type: 'integer' },
              total: { type: 'integer' },
              totalPages: { type: 'integer' },
            },
          },
          meta: { $ref: '#/components/schemas/ResponseMeta' },
        },
      },
      GuideReviewCreateRequest: {
        type: 'object',
        required: ['bookingId', 'rating'],
        properties: {
          bookingId: { type: 'integer', minimum: 1, description: 'Accepted booking that qualifies this review' },
          rating: { type: 'integer', minimum: 1, maximum: 5, example: 5 },
          comment: { type: 'string', maxLength: 2000 },
        },
      },
      GuideReviewUpdateRequest: {
        type: 'object',
        description: 'At least one field is required. comment may be null to clear it.',
        properties: {
          rating: { type: 'integer', minimum: 1, maximum: 5 },
          comment: { type: ['string', 'null'], maxLength: 2000 },
        },
      },
      GuideReviewAuthor: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          firstName: { type: 'string' },
          lastName: { type: 'string' },
        },
      },
      GuideReview: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          guideId: { type: 'integer' },
          rating: { type: 'integer', minimum: 1, maximum: 5 },
          comment: { type: ['string', 'null'] },
          member: { $ref: '#/components/schemas/GuideReviewAuthor' },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
      GuideReviewResponse: {
        type: 'object',
        required: ['success', 'data', 'meta'],
        properties: {
          success: { type: 'boolean', const: true },
          data: { $ref: '#/components/schemas/GuideReview' },
          meta: { $ref: '#/components/schemas/ResponseMeta' },
        },
      },
      GuideReviewDeleteResponse: {
        type: 'object',
        required: ['success', 'data', 'meta'],
        properties: {
          success: { type: 'boolean', const: true },
          data: {
            type: 'object',
            required: ['deleted'],
            properties: { deleted: { type: 'boolean', const: true } },
          },
          meta: { $ref: '#/components/schemas/ResponseMeta' },
        },
      },
      GuideReviewListResponse: {
        type: 'object',
        required: ['success', 'data', 'meta'],
        properties: {
          success: { type: 'boolean', const: true },
          data: {
            type: 'object',
            properties: {
              reviews: { type: 'array', items: { $ref: '#/components/schemas/GuideReview' } },
              page: { type: 'integer' },
              limit: { type: 'integer' },
              total: { type: 'integer' },
              totalPages: { type: 'integer' },
            },
          },
          meta: { $ref: '#/components/schemas/ResponseMeta' },
        },
      },
      GuideProfileUpdateRequest: {
        type: 'object',
        description:
          'All fields optional. null clears a field, [] clears an array. Restricted fields (verificationStatus, profileStatus, userId) are rejected.',
        properties: {
          firstName: { type: 'string', maxLength: 60 },
          lastName: { type: 'string', maxLength: 60 },
          headline: { type: ['string', 'null'], maxLength: 160 },
          bio: { type: ['string', 'null'], maxLength: 2000 },
          baseCity: { type: ['string', 'null'], maxLength: 120 },
          countryCode: { type: ['string', 'null'], pattern: '^[A-Z]{2}$' },
          guidingAreas: { type: ['array', 'null'], items: { type: 'string' }, maxItems: 50 },
          languages: { type: ['array', 'null'], items: { type: 'string' }, maxItems: 20 },
          yearsOfExperience: { type: ['integer', 'null'], minimum: 0, maximum: 80 },
          specialties: { type: ['array', 'null'], items: { type: 'string' }, maxItems: 50 },
          certificationTitle: { type: ['string', 'null'], maxLength: 160 },
          tourPreferences: {
            type: ['object', 'null'],
            properties: {
              privateTours: { type: 'boolean' },
              groupTours: { type: 'boolean' },
              typicalDuration: { type: 'string', maxLength: 60 },
              maxGroupSize: { type: 'integer', minimum: 1, maximum: 200 },
            },
          },
          hourlyRate: {
            type: ['object', 'null'],
            required: ['amount', 'currency'],
            properties: {
              amount: { type: 'number', minimum: 0 },
              currency: { type: 'string', pattern: '^[A-Z]{3}$' },
            },
          },
          contactPhone: { type: ['string', 'null'] },
          website: { type: ['string', 'null'], format: 'uri', maxLength: 500 },
        },
      },
      GuideProfile: {
        type: 'object',
        properties: {
          firstName: { type: 'string' },
          lastName: { type: 'string' },
          headline: { type: ['string', 'null'] },
          bio: { type: ['string', 'null'] },
          baseCity: { type: ['string', 'null'] },
          countryCode: { type: ['string', 'null'] },
          guidingAreas: { type: ['array', 'null'], items: { type: 'string' } },
          languages: { type: ['array', 'null'], items: { type: 'string' } },
          yearsOfExperience: { type: ['integer', 'null'] },
          specialties: { type: ['array', 'null'], items: { type: 'string' } },
          certificationTitle: { type: ['string', 'null'] },
          tourPreferences: { type: ['object', 'null'] },
          hourlyRate: { type: ['object', 'null'] },
          contactPhone: { type: ['string', 'null'] },
          website: { type: ['string', 'null'] },
          coverImage: {
            type: ['object', 'null'],
            properties: { url: { type: 'string' } },
          },
          profileImage: {
            type: ['object', 'null'],
            properties: { url: { type: 'string' } },
          },
          verificationStatus: { type: 'string', enum: ['unverified', 'pending', 'verified', 'rejected'] },
          profileStatus: { type: 'string', enum: ['draft', 'published', 'suspended'] },
          updatedAt: { type: ['string', 'null'], format: 'date-time' },
        },
      },
      GuideProfileResponse: {
        type: 'object',
        required: ['success', 'data', 'meta'],
        properties: {
          success: { type: 'boolean', const: true },
          data: { $ref: '#/components/schemas/GuideProfile' },
          meta: { $ref: '#/components/schemas/ResponseMeta' },
        },
      },
      GuideCoverResponse: {
        type: 'object',
        required: ['success', 'data', 'meta'],
        properties: {
          success: { type: 'boolean', const: true },
          data: {
            type: 'object',
            properties: {
              coverImage: {
                type: ['object', 'null'],
                properties: { url: { type: 'string' } },
              },
            },
          },
          meta: { $ref: '#/components/schemas/ResponseMeta' },
        },
      },
      GuidePublicCard: {
        type: 'object',
        properties: {
          id: { type: 'integer', description: "Guide's user id — use in /guides/{id} and connections" },
          firstName: { type: 'string' },
          lastName: { type: 'string' },
          headline: { type: ['string', 'null'] },
          baseCity: { type: ['string', 'null'] },
          countryCode: { type: ['string', 'null'] },
          countryName: { type: ['string', 'null'] },
          languages: { type: ['array', 'null'], items: { type: 'string' } },
          yearsOfExperience: { type: ['integer', 'null'] },
          specialties: { type: ['array', 'null'], items: { type: 'string' } },
          hourlyRate: {
            type: ['object', 'null'],
            properties: { amount: { type: 'number' }, currency: { type: 'string' } },
          },
          maxGroupSize: { type: ['integer', 'null'] },
          profileImage: { type: ['object', 'null'], properties: { url: { type: 'string' } } },
          coverImage: { type: ['object', 'null'], properties: { url: { type: 'string' } } },
          verificationStatus: { type: 'string', enum: ['unverified', 'pending', 'verified', 'rejected'] },
          rating: { type: ['number', 'null'], description: 'Average published-review rating, rounded to one decimal; null when there are no reviews' },
          reviewCount: { type: 'integer' },
        },
      },
      GuidePublicDetail: {
        allOf: [
          { $ref: '#/components/schemas/GuidePublicCard' },
          {
            type: 'object',
            properties: {
              bio: { type: ['string', 'null'] },
              guidingAreas: { type: ['array', 'null'], items: { type: 'string' } },
              certificationTitle: { type: ['string', 'null'] },
              tourPreferences: { type: ['object', 'null'] },
            },
          },
        ],
      },
      GuidePublicResponse: {
        type: 'object',
        required: ['success', 'data', 'meta'],
        properties: {
          success: { type: 'boolean', const: true },
          data: { $ref: '#/components/schemas/GuidePublicDetail' },
          meta: { $ref: '#/components/schemas/ResponseMeta' },
        },
      },
      GuideListResponse: {
        type: 'object',
        required: ['success', 'data', 'meta'],
        properties: {
          success: { type: 'boolean', const: true },
          data: {
            type: 'object',
            properties: {
              guides: { type: 'array', items: { $ref: '#/components/schemas/GuidePublicCard' } },
              page: { type: 'integer' },
              limit: { type: 'integer' },
              total: { type: 'integer' },
              totalPages: { type: 'integer' },
            },
          },
          meta: { $ref: '#/components/schemas/ResponseMeta' },
        },
      },
      GuideProfileImageResponse: {
        type: 'object',
        required: ['success', 'data', 'meta'],
        properties: {
          success: { type: 'boolean', const: true },
          data: {
            type: 'object',
            properties: {
              profileImage: {
                type: ['object', 'null'],
                properties: { url: { type: 'string' } },
              },
            },
          },
          meta: { $ref: '#/components/schemas/ResponseMeta' },
        },
      },
      ResponseMeta: meta,
      ErrorResponse: {
        type: 'object',
        required: ['success', 'error', 'meta'],
        properties: {
          success: { type: 'boolean', const: false },
          error: {
            type: 'object',
            required: ['code', 'message'],
            properties: {
              code: { type: 'string', enum: Object.values(ERROR_CODES) },
              message: { type: 'string' },
              details: {},
            },
          },
          meta: { $ref: '#/components/schemas/ResponseMeta' },
        },
      },
      ContentPageRequest: {
        type: 'object',
        required: ['slug', 'title', 'bodyHtml'],
        properties: {
          slug: {
            type: 'string',
            pattern: '^[a-z0-9]+(-[a-z0-9]+)*$',
            minLength: 2,
            maxLength: 120,
            description: 'Unique URL identifier, e.g. terms-of-use',
          },
          title: { type: 'string', minLength: 1, maxLength: 255 },
          bodyHtml: {
            type: 'string',
            minLength: 1,
            maxLength: 500000,
            description: 'Page body as HTML — sanitized server-side on save',
          },
          published: { type: 'boolean', default: true },
        },
      },
      ContentPageUpdateRequest: {
        type: 'object',
        description: 'Partial update — at least one field required',
        properties: {
          slug: {
            type: 'string',
            pattern: '^[a-z0-9]+(-[a-z0-9]+)*$',
            minLength: 2,
            maxLength: 120,
          },
          title: { type: 'string', minLength: 1, maxLength: 255 },
          bodyHtml: { type: 'string', minLength: 1, maxLength: 500000 },
          published: { type: 'boolean' },
        },
      },
      ContentPage: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          slug: { type: 'string' },
          title: { type: 'string' },
          bodyHtml: { type: 'string', description: 'Sanitized HTML body' },
          image: { type: 'string', nullable: true },
          published: { type: 'boolean' },
          viewCount: { type: 'integer' },
          createdBy: { type: 'integer', nullable: true },
          updatedBy: { type: 'integer', nullable: true },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
      ContentPageResponse: {
        type: 'object',
        required: ['success', 'data', 'meta'],
        properties: {
          success: { type: 'boolean', const: true },
          data: {
            type: 'object',
            required: ['page'],
            properties: { page: { $ref: '#/components/schemas/ContentPage' } },
          },
          meta: { $ref: '#/components/schemas/ResponseMeta' },
        },
      },
      PublicContentPageResponse: {
        type: 'object',
        required: ['success', 'data', 'meta'],
        properties: {
          success: { type: 'boolean', const: true },
          data: {
            type: 'object',
            required: ['page'],
            properties: {
              page: {
                type: 'object',
                properties: {
                  slug: { type: 'string' },
                  title: { type: 'string' },
                  bodyHtml: { type: 'string', description: 'Sanitized HTML body' },
                  image: { type: 'string', nullable: true },
                  viewCount: { type: 'integer' },
                  updatedAt: { type: 'string', format: 'date-time' },
                },
              },
            },
          },
          meta: { $ref: '#/components/schemas/ResponseMeta' },
        },
      },
      HealthResponse: {
        type: 'object',
        required: ['success', 'data', 'meta'],
        properties: {
          success: { type: 'boolean', const: true },
          data: {
            type: 'object',
            required: [
              'status',
              'service',
              'version',
              'environment',
              'apiVersion',
              'uptimeSeconds',
              'timestamp',
              'checks',
            ],
            properties: {
              status: { type: 'string', enum: ['ok', 'degraded'] },
              service: { type: 'string', example: appConfig.name },
              version: { type: 'string', example: appConfig.version },
              environment: { type: 'string', enum: ['development', 'test', 'production'] },
              apiVersion: { type: 'string', example: appConfig.apiVersion },
              uptimeSeconds: { type: 'integer', minimum: 0 },
              timestamp: { type: 'string', format: 'date-time' },
              checks: {
                type: 'object',
                properties: {
                  database: { type: 'string', enum: ['up', 'down', 'not_configured'] },
                },
              },
            },
          },
          meta: { $ref: '#/components/schemas/ResponseMeta' },
        },
      },
    },
  },
} as const;
