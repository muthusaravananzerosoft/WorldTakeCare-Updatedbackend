import { AppError } from '../common/errors/app-error.js';
import type { FavoriteCard } from '../entities/favorite.types.js';
import type { FavoriteRepository } from '../repositories/favorite.repository.js';
import { favoriteRepository } from '../repositories/favorite.repository.js';

export interface FavoriteServiceDeps {
  favorites: FavoriteRepository;
}

/**
 * Favourites — private per-user bookmark list. Owner identity always comes
 * from req.user; the target must be a publicly visible member or a
 * published guide (mirrors what the favourite button can point at).
 */
export function createFavoriteService(deps: FavoriteServiceDeps) {
  const { favorites } = deps;

  return {
    /** Idempotent add — duplicates are impossible by check + INSERT IGNORE. */
    async add(ownerId: number, targetId: number) {
      if (ownerId === targetId) {
        throw AppError.badRequest('You cannot favourite yourself');
      }
      const target = await favorites.findTarget(targetId);
      if (!target) throw AppError.notFound('User not found or not publicly visible');
      if (!(await favorites.exists(ownerId, targetId))) {
        await favorites.add(ownerId, targetId);
      }
      return { isFavorite: true, type: target.type };
    },

    /** Idempotent remove — succeeds whether or not the row existed. */
    async remove(ownerId: number, targetId: number) {
      await favorites.remove(ownerId, targetId);
      return { isFavorite: false };
    },

    /** Heart-button state for one target. */
    async status(ownerId: number, targetId: number) {
      return { isFavorite: await favorites.exists(ownerId, targetId) };
    },

    /** The owner's full list — members and guides in one response. */
    async list(ownerId: number): Promise<{ favorites: FavoriteCard[] }> {
      return { favorites: await favorites.findCardsByOwner(ownerId) };
    },
  };
}

export type FavoriteService = ReturnType<typeof createFavoriteService>;

export const favoriteService = createFavoriteService({ favorites: favoriteRepository });
