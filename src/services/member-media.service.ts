import { randomUUID } from 'node:crypto';
import { readFile, unlink } from 'node:fs/promises';
import { AppError } from '../common/errors/app-error.js';
import type { MemberMediaKind, MemberMediaRecord } from '../entities/member-media.types.js';
import { localDiskStorage } from '../integrations/storage/local-disk-storage.js';
import type { MediaStorage } from '../integrations/storage/media-storage.interface.js';
import type { MemberMediaRepository } from '../repositories/member-media.repository.js';
import { memberMediaRepository } from '../repositories/member-media.repository.js';
import type { ProfileRepository } from '../repositories/profile.repository.js';
import { profileRepository } from '../repositories/profile.repository.js';
import { validatePostMedia } from './post.service.js';

export interface MemberMediaPage {
  media: MemberMediaRecord[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

interface MemberMediaServiceDeps {
  media: MemberMediaRepository;
  profiles: ProfileRepository;
  storage?: MediaStorage;
}

/**
 * Member profile galleries — photos and videos uploaded from Edit Profile,
 * shown on the member's public profile page. Uploads reuse the exact post-media
 * pipeline (signature validation + per-type size caps); files land in
 * /uploads/member-media/<userId>/.
 */
export function createMemberMediaService(deps: MemberMediaServiceDeps) {
  const { media, profiles } = deps;
  const storage = deps.storage ?? localDiskStorage;

  /** Disk-buffered uploads leave a temp file at req.file.path — remove it after storing (a putFile rename already consumed it). */
  async function cleanupTempFile(file: Express.Multer.File) {
    if (!file.path) return;
    try {
      await unlink(file.path);
    } catch {
      // already moved or gone — best effort
    }
  }

  async function storeFile(
    userId: number,
    file: Express.Multer.File,
    type: { mime: string; ext: string },
  ) {
    const key = `member-media/${userId}/${randomUUID()}.${type.ext}`;
    if (file.buffer?.length || !file.path) {
      return storage.put(key, file.buffer, type.mime);
    }
    if (storage.putFile) {
      return storage.putFile(key, file.path, type.mime);
    }
    return storage.put(key, await readFile(file.path), type.mime);
  }

  /** Deletes a file we stored; foreign / legacy URLs are left alone. */
  async function deleteStoredFile(url: string) {
    const prefix = storage.getUrl('');
    if (!url.startsWith(prefix)) return;
    try {
      await storage.delete(url.slice(prefix.length));
    } catch {
      // best effort
    }
  }

  async function listPage(
    ownerId: number,
    options: { kind?: MemberMediaKind | undefined; page: number; limit: number },
  ): Promise<MemberMediaPage> {
    const { rows, total } = await media.listByUser(ownerId, {
      kind: options.kind,
      limit: options.limit,
      offset: (options.page - 1) * options.limit,
    });
    return {
      media: rows,
      page: options.page,
      limit: options.limit,
      total,
      totalPages: Math.ceil(total / options.limit),
    };
  }

  return {
    /** POST /users/me/media — one image (≤15 MB) or video (≤200 MB) per call. */
    async upload(userId: number, file: Express.Multer.File | undefined) {
      if (!file) throw AppError.badRequest('Attach an image or video file');
      const type = await validatePostMedia(file);
      try {
        const stored = await storeFile(userId, file, type);
        const id = await media.insert({
          userId,
          kind: type.mediaType,
          url: stored.url,
          mimeType: stored.contentType,
          sizeBytes: stored.sizeBytes,
        });
        const record = await media.findOwned(id, userId);
        if (!record) throw new Error('Media insert failed');
        return { media: record };
      } finally {
        await cleanupTempFile(file);
      }
    },

    /** GET /users/me/media — the owner's own gallery (edit-profile manager). */
    listMine(userId: number, options: { kind?: MemberMediaKind | undefined; page: number; limit: number }) {
      return listPage(userId, options);
    },

    /**
     * GET /users/:id/media — public profile gallery. Same visibility rules as
     * the member profile page: 404 for deleted/suspended/hidden/non-members.
     */
    async listPublic(
      memberId: number,
      options: { kind?: MemberMediaKind | undefined; page: number; limit: number },
    ) {
      const member = await profiles.findPublicMemberRow(memberId);
      if (!member) throw AppError.notFound('Member not found');
      return listPage(memberId, options);
    },

    /** DELETE /users/me/media/:mediaId — owner only; removes the row and the stored file. */
    async remove(userId: number, mediaId: number) {
      const found = await media.findOwned(mediaId, userId);
      if (!found) throw AppError.notFound('Media not found');
      await media.delete(mediaId);
      await deleteStoredFile(found.url);
      return { mediaId, deleted: true };
    },
  };
}

export type MemberMediaService = ReturnType<typeof createMemberMediaService>;

export const memberMediaService = createMemberMediaService({
  media: memberMediaRepository,
  profiles: profileRepository,
});
