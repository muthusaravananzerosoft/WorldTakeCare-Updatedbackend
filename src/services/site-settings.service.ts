import { randomUUID } from 'node:crypto';
import { readFile, unlink } from 'node:fs/promises';
import { AppError } from '../common/errors/app-error.js';
import { localDiskStorage } from '../integrations/storage/local-disk-storage.js';
import type { MediaStorage } from '../integrations/storage/media-storage.interface.js';
import type {
  SiteSettingsRepository,
} from '../repositories/site-settings.repository.js';
import { siteSettingsRepository } from '../repositories/site-settings.repository.js';
import { validatePostMedia } from './post.service.js';

export interface SiteSettings {
  introVideoUrl: string | null;
  worldclockEmbed: string | null;
}

interface SiteSettingsServiceDeps {
  settings: SiteSettingsRepository;
  storage?: MediaStorage;
}

function toPublic(rows: Record<'intro_video_url' | 'worldclock_embed', string | null>): SiteSettings {
  return { introVideoUrl: rows.intro_video_url, worldclockEmbed: rows.worldclock_embed };
}

/**
 * Admin-managed site settings — the sticky "Play Video" intro video and the
 * "Time around the world" embed (legacy worldclock.embed_code).
 */
export function createSiteSettingsService(deps: SiteSettingsServiceDeps) {
  const { settings } = deps;
  const storage = deps.storage ?? localDiskStorage;

  async function cleanupTempFile(file: Express.Multer.File) {
    if (!file.path) return;
    try {
      await unlink(file.path);
    } catch {
      // already moved or gone — best effort
    }
  }

  /** Deletes a file we stored under /uploads/; foreign URLs are left alone. */
  async function deleteStoredFile(url: string | null) {
    if (!url) return;
    const prefix = storage.getUrl('');
    if (!url.startsWith(prefix)) return;
    try {
      await storage.delete(url.slice(prefix.length));
    } catch {
      // best effort
    }
  }

  return {
    /** Public site settings — consumed by the sticky video button + world-clock widget. */
    async getPublic() {
      return { settings: toPublic(await settings.getAll()) };
    },

    /** Admin read — same payload the public endpoint serves. */
    async getAdmin() {
      return { settings: toPublic(await settings.getAll()) };
    },

    async update(input: {
      introVideoUrl?: string | null | undefined;
      worldclockEmbed?: string | null | undefined;
    }) {
      if (input.introVideoUrl !== undefined) {
        const before = (await settings.getAll()).intro_video_url;
        await settings.set('intro_video_url', input.introVideoUrl);
        if (before && before !== input.introVideoUrl) await deleteStoredFile(before);
      }
      if (input.worldclockEmbed !== undefined) {
        await settings.set('worldclock_embed', input.worldclockEmbed);
      }
      return { settings: toPublic(await settings.getAll()) };
    },

    /**
     * Admin intro-video upload — multipart `video` field, same validation as
     * post media (MP4/MOV/WebM ≤200 MB, signature-checked). Stores under
     * /uploads/site/ and points intro_video_url at the new file.
     */
    async uploadIntroVideo(file: Express.Multer.File | undefined) {
      if (!file) throw AppError.badRequest('Attach a video file');
      const type = await validatePostMedia(file);
      if (type.mediaType !== 'video') {
        throw AppError.badRequest('The intro video must be a video file (MP4/MOV/WebM)');
      }
      try {
        const key = `site/${randomUUID()}.${type.ext}`;
        const stored = file.buffer?.length || !file.path
          ? await storage.put(key, file.buffer, type.mime)
          : storage.putFile
            ? await storage.putFile(key, file.path, type.mime)
            : await storage.put(key, await readFile(file.path), type.mime);
        const before = (await settings.getAll()).intro_video_url;
        await settings.set('intro_video_url', stored.url);
        if (before && before !== stored.url) await deleteStoredFile(before);
        return { settings: toPublic(await settings.getAll()) };
      } finally {
        await cleanupTempFile(file);
      }
    },
  };
}

export type SiteSettingsService = ReturnType<typeof createSiteSettingsService>;

export const siteSettingsService = createSiteSettingsService({
  settings: siteSettingsRepository,
});
