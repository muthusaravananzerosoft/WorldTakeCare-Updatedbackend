import { randomUUID } from 'node:crypto';
import { AppError } from '../common/errors/app-error.js';
import type {
  GuideListFilters,
  GuideProfilePatchInput,
  GuideProfileResult,
  GuidePublicDetail,
} from '../entities/guide-profile.types.js';
import type { PageRequest } from '../repositories/repository.interface.js';
import { validateImageUpload } from '../integrations/storage/image-validation.js';
import { keyFromStoredUrl } from '../integrations/storage/local-disk-storage.js';
import { localDiskStorage } from '../integrations/storage/local-disk-storage.js';
import type { MediaStorage } from '../integrations/storage/media-storage.interface.js';
import type { FavoriteRepository } from '../repositories/favorite.repository.js';
import { favoriteRepository } from '../repositories/favorite.repository.js';
import type { GuideProfileRepository } from '../repositories/guide-profile.repository.js';
import { guideProfileRepository } from '../repositories/guide-profile.repository.js';
import type { UserRepository } from '../repositories/user.repository.js';
import { userRepository } from '../repositories/user.repository.js';

export interface GuideProfileServiceDeps {
  profiles: GuideProfileRepository;
  users: UserRepository;
  storage: MediaStorage;
  favorites: FavoriteRepository;
}

/** Fields a profile must complete before it can go public. */
function missingPublishFields(p: GuideProfileResult): string[] {
  const missing: string[] = [];
  if (!p.headline) missing.push('headline');
  if (!p.bio) missing.push('bio');
  if (!p.baseCity) missing.push('baseCity');
  if (!p.countryCode) missing.push('countryCode');
  if (!p.languages || p.languages.length === 0) missing.push('languages');
  if (!p.specialties || p.specialties.length === 0) missing.push('specialties');
  if (p.yearsOfExperience === null) missing.push('yearsOfExperience');
  if (!p.profileImage) missing.push('profileImage');
  return missing;
}

/** Persisted image columns — cover and profile photo share the same pipeline. */
type ImageKind = 'cover' | 'profile';
const IMAGE_KIND: Record<
  ImageKind,
  { keyDir: string; urlField: 'coverImage' | 'profileImage'; setUrl: 'setCoverImageUrl' | 'setProfileImageUrl' }
> = {
  cover: { keyDir: 'guide-covers', urlField: 'coverImage', setUrl: 'setCoverImageUrl' },
  profile: { keyDir: 'guide-photos', urlField: 'profileImage', setUrl: 'setProfileImageUrl' },
};

export function createGuideProfileService(deps: GuideProfileServiceDeps) {
  const { profiles, users, storage, favorites } = deps;

  async function uploadImage(userId: number, file: Express.Multer.File | undefined, kind: ImageKind) {
    const cfg = IMAGE_KIND[kind];
    const { file: image, ...type } = validateImageUpload(file);

    const previous = await profiles.findByUserId(userId);
    const oldKey = keyFromStoredUrl(previous?.[cfg.urlField]?.url ?? null);

    // Upload first — the old file is only removed after the new one is
    // stored AND the DB row points at it.
    const key = `${cfg.keyDir}/${userId}/${randomUUID()}.${type.ext}`;
    const stored = await storage.put(key, image.buffer, type.mime);
    await profiles[cfg.setUrl](userId, stored.url);

    if (oldKey) await storage.delete(oldKey).catch(() => undefined);

    return stored.url;
  }

  async function removeImage(userId: number, kind: ImageKind) {
    const cfg = IMAGE_KIND[kind];
    const previous = await profiles.findByUserId(userId);
    const oldKey = keyFromStoredUrl(previous?.[cfg.urlField]?.url ?? null);

    await profiles[cfg.setUrl](userId, null);
    if (oldKey) await storage.delete(oldKey).catch(() => undefined);
  }

  return {
    /**
     * Own profile, or a documented empty shell when none exists yet — the
     * form renders immediately and PATCH creates on first save.
     */
    async get(userId: number): Promise<GuideProfileResult> {
      const existing = await profiles.findByUserId(userId);
      if (existing) return existing;

      const user = await users.findById(userId);
      if (!user) throw AppError.notFound('User not found');
      return {
        firstName: user.firstName,
        lastName: user.lastName,
        headline: null,
        bio: null,
        baseCity: null,
        countryCode: null,
        guidingAreas: null,
        languages: null,
        yearsOfExperience: null,
        specialties: null,
        certificationTitle: null,
        tourPreferences: null,
        hourlyRate: null,
        contactPhone: null,
        website: null,
        coverImage: null,
        profileImage: null,
        verificationStatus: 'unverified',
        profileStatus: 'draft',
        updatedAt: null, // profile row doesn't exist yet
      };
    },

    async update(userId: number, patch: GuideProfilePatchInput): Promise<GuideProfileResult> {
      return profiles.upsert(userId, patch);
    },

    async uploadCover(userId: number, file: Express.Multer.File | undefined) {
      const url = await uploadImage(userId, file, 'cover');
      return { coverImage: { url } };
    },

    async deleteCover(userId: number) {
      await removeImage(userId, 'cover');
      return { coverImage: null };
    },

    async uploadProfileImage(userId: number, file: Express.Multer.File | undefined) {
      const url = await uploadImage(userId, file, 'profile');
      return { profileImage: { url } };
    },

    async deleteProfileImage(userId: number) {
      await removeImage(userId, 'profile');
      return { profileImage: null };
    },

    /** Public listing — published, active guides only. */
    async listPublic(filters: GuideListFilters, request: PageRequest, viewerId?: number) {
      const page = await profiles.findPublicPage(filters, request);
      const favIds = viewerId
        ? new Set(await favorites.findIdsByOwner(viewerId, page.items.map((g) => g.id)))
        : new Set<number>();
      return {
        guides: page.items.map((g) => ({ ...g, isFavorite: favIds.has(g.id) })),
        page: page.page,
        limit: page.pageSize,
        total: page.totalItems,
        totalPages: Math.ceil(page.totalItems / page.pageSize),
      };
    },

    /** Public detail — 404 for missing, draft, suspended or non-guide rows. */
    async getPublicById(userId: number, viewerId?: number): Promise<GuidePublicDetail> {
      const guide = await profiles.findPublicById(userId);
      if (!guide) throw AppError.notFound('Guide not found');
      return {
        ...guide,
        isFavorite: viewerId ? await favorites.exists(viewerId, userId) : false,
      };
    },

    /**
     * Publish own profile. Completeness is enforced before flipping the
     * status; verificationStatus stays backend-managed (unchanged here).
     * Idempotent — re-publishing an already public profile just returns it.
     */
    async publish(userId: number): Promise<GuideProfileResult> {
      const profile = await profiles.findByUserId(userId);
      if (!profile) throw AppError.notFound('Profile not found — save your profile first');

      const missing = missingPublishFields(profile);
      if (missing.length > 0) {
        throw AppError.badRequest('Complete your profile before publishing', { missing });
      }

      await profiles.setProfileStatus(userId, 'published');
      const updated = await profiles.findByUserId(userId);
      if (!updated) throw AppError.notFound('Profile not found');
      return updated;
    },
  };
}

export type GuideProfileService = ReturnType<typeof createGuideProfileService>;

export const guideProfileService = createGuideProfileService({
  profiles: guideProfileRepository,
  users: userRepository,
  storage: localDiskStorage,
  favorites: favoriteRepository,
});
