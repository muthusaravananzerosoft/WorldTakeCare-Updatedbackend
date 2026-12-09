import { existsSync } from 'node:fs';
import { z } from 'zod';

// Load `.env` with Node's built-in loader (no dotenv dependency). Real
// environment variables always win because loadEnvFile never overrides them.
if (process.env.NODE_ENV !== 'test' && existsSync('.env')) {
  process.loadEnvFile('.env');
}

const booleanString = z.enum(['true', 'false']).transform((value) => value === 'true');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CORS_ORIGINS: z
    .string({ error: 'CORS_ORIGINS is required (comma-separated list of allowed origins)' })
    .min(1, 'CORS_ORIGINS must not be empty')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
    )
    .pipe(z.array(z.url({ error: 'Each CORS origin must be a valid URL' })).min(1)),
  API_DOCS_ENABLED: booleanString.optional(),
  // Optional: API runs without a database until this is set (health reports 'not_configured').
  DATABASE_URL: z
    .url({ error: 'DATABASE_URL must be a valid URL, e.g. mysql://root@localhost:3306/dbname' })
    .optional(),
  DATABASE_POOL_SIZE: z.coerce.number().int().min(1).max(100).default(10),
  LOG_FORMAT: z.enum(['dev', 'combined', 'common', 'short', 'tiny']).default('dev'),
  JSON_BODY_LIMIT: z.string().default('1mb'),
  TRUST_PROXY: z
    .string()
    .default('false')
    .transform((value): boolean | number => {
      if (value === 'true') return true;
      if (value === 'false') return false;
      const hops = Number(value);
      return Number.isInteger(hops) && hops >= 0 ? hops : false;
    }),
  SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
  // Auth — dev default keeps local runs/test working; MUST be overridden in production.
  JWT_ACCESS_SECRET: z.string().min(32).default('dev-only-secret-change-me-0123456789'),
  // Minutes until an access token expires. 0 = access tokens never expire.
  ACCESS_TOKEN_TTL_MIN: z.coerce.number().int().min(0).default(0),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
  // Base URL used to build links inside transactional emails.
  APP_BASE_URL: z
    .url()
    .default('http://localhost:4000')
    .transform((value) => value.replace(/\/+$/, '')),
  // Frontend site base URL — activation/reset email links point at the
  // web app's pages, which then call the API themselves.
  WEB_APP_URL: z
    .url()
    .default('http://localhost:3000')
    .transform((value) => value.replace(/\/+$/, '')),
  // Outbound mail. When SMTP_HOST is unset the app uses the console mailer
  // (links printed to the server log) — real SMTP activates automatically.
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_SECURE: z
    .string()
    .default('false')
    .transform((value) => value === 'true'),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().default('WorldTaker <no-reply@worldtaker.local>'),
  // Public contact form — messages are emailed to this admin inbox.
  CONTACT_TO: z.email().default('muthusaravanan.zerosoft@gmail.com'),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(100),
  UPLOAD_MAX_FILE_SIZE_MB: z.coerce.number().int().positive().max(100).default(15),
  // Local-disk media storage root; objects are served under /uploads/*.
  // Swap the MediaStorage adapter for object storage in production later.
  MEDIA_STORAGE_DIR: z.string().min(1).default('uploads'),
  // Google sign-in — the OAuth client id the frontend's Google button uses.
  // POST /auth/social verifies id tokens against this audience; unset disables it.
  GOOGLE_CLIENT_ID: z.string().optional(),
  // Server-side OAuth (Microsoft / Apple / X redirect flow). Each provider is
  // enabled only when its env values are present.
  MICROSOFT_CLIENT_ID: z.string().optional(),
  MICROSOFT_CLIENT_SECRET: z.string().optional(),
  APPLE_CLIENT_ID: z.string().optional(),
  APPLE_TEAM_ID: z.string().optional(),
  APPLE_KEY_ID: z.string().optional(),
  /** Contents of the AuthKey .p8 file; '\n' escapes are normalized to real newlines. */
  APPLE_PRIVATE_KEY: z.string().optional(),
  TWITTER_CLIENT_ID: z.string().optional(),
  TWITTER_CLIENT_SECRET: z.string().optional(),
  // Where the browser lands after an OAuth callback. Tokens ride in the URL
  // hash; defaults to {WEB_APP_URL}/login.
  OAUTH_FRONTEND_REDIRECT: z.url().optional(),
  // ---- Realtime chat + WebRTC calls (Socket.io) ----
  // Max characters in one chat message (after trimming).
  CHAT_MESSAGE_MAX_LENGTH: z.coerce.number().int().min(1).max(10_000).default(2000),
  // Private chat attachment store — outside MEDIA_STORAGE_DIR so files are
  // only reachable through the authenticated /chat/attachments/:id route.
  CHAT_STORAGE_DIR: z.string().min(1).default('chat-uploads'),
  // Per-file cap for chat attachments (videos need more than profile photos).
  CHAT_MAX_FILE_SIZE_MB: z.coerce.number().int().positive().max(200).default(50),
  // Seconds an unanswered call rings before the server marks it missed.
  CALL_RING_TIMEOUT_SEC: z.coerce.number().int().min(10).max(120).default(40),
  // Comma-separated STUN URLs (free). Defaults to Google's public STUN server.
  STUN_URLS: z.string().default('stun:stun.l.google.com:19302'),
  // Optional TURN relay (Metered free tier now, self-hosted coturn later).
  // Comma-separated, e.g. turn:global.relay.metered.ca:80,turns:global.relay.metered.ca:443?transport=tcp
  TURN_URLS: z.string().optional(),
  TURN_USERNAME: z.string().optional(),
  TURN_CREDENTIAL: z.string().optional(),
});

export type Env = z.infer<typeof envSchema>;

function loadEnv(): Env {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return parsed.data;
}

export const env = loadEnv();
