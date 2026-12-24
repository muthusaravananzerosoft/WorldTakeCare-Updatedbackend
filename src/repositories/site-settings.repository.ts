import { databaseClient } from '../database/client.js';

/**
 * Admin-managed site settings (site_settings) — replaces the legacy
 * `worldclock` table and holds the intro-video URL for the sticky button.
 */

export const SITE_SETTING_KEYS = ['intro_video_url', 'worldclock_embed'] as const;
export type SiteSettingKey = (typeof SITE_SETTING_KEYS)[number];

export interface SiteSettingsRepository {
  getAll(): Promise<Record<SiteSettingKey, string | null>>;
  set(key: SiteSettingKey, value: string | null): Promise<void>;
}

export const siteSettingsRepository: SiteSettingsRepository = {
  async getAll() {
    const rows = await databaseClient.query<{ setting_key: string; setting_value: string | null }>(
      `SELECT setting_key, setting_value FROM site_settings
        WHERE setting_key IN (${SITE_SETTING_KEYS.map(() => '?').join(',')})`,
      [...SITE_SETTING_KEYS],
    );
    const map = new Map(rows.map((r) => [r.setting_key, r.setting_value]));
    return {
      intro_video_url: map.get('intro_video_url') ?? null,
      worldclock_embed: map.get('worldclock_embed') ?? null,
    };
  },

  async set(key, value) {
    await databaseClient.execute(
      `INSERT INTO site_settings (setting_key, setting_value) VALUES (?, ?)
        ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
      [key, value],
    );
  },
};
