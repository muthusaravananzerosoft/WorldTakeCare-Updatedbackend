import { describe, expect, it, vi } from 'vitest';
import type { FavoriteCard, FavoriteTarget } from '../src/entities/favorite.types.js';
import type { FavoriteRepository } from '../src/repositories/favorite.repository.js';
import { createFavoriteService } from '../src/services/favorite.service.js';

function fakeFavorites(target: FavoriteTarget | null = { id: 20, type: 'member' }) {
  const store = new Set<number>();
  const cards: FavoriteCard[] = [];
  const favorites: FavoriteRepository = {
    findTarget: vi.fn(async (id: number) => (target && id === target.id ? target : null)),
    exists: vi.fn(async (_o: number, t: number) => store.has(t)),
    add: vi.fn(async (_o: number, t: number) => void store.add(t)),
    remove: vi.fn(async (_o: number, t: number) => store.delete(t)),
    findCardsByOwner: vi.fn(async () => cards),
    findIdsByOwner: vi.fn(async (_o: number, targets: number[]) =>
      targets.filter((t) => store.has(t)),
    ),
  };
  return { favorites, store, cards };
}

describe('favoriteService.add', () => {
  it('rejects favouriting yourself before hitting the repository', async () => {
    const { favorites } = fakeFavorites();
    const svc = createFavoriteService({ favorites });

    await expect(svc.add(20, 20)).rejects.toMatchObject({ statusCode: 400 });
    expect(favorites.findTarget).not.toHaveBeenCalled();
  });

  it('404s when the target is missing or not publicly visible', async () => {
    const { favorites } = fakeFavorites(null);
    const svc = createFavoriteService({ favorites });

    await expect(svc.add(10, 99)).rejects.toMatchObject({ statusCode: 404 });
    expect(favorites.add).not.toHaveBeenCalled();
  });

  it('inserts a member favourite and reports its type', async () => {
    const { favorites } = fakeFavorites();
    const svc = createFavoriteService({ favorites });

    await expect(svc.add(10, 20)).resolves.toEqual({ isFavorite: true, type: 'member' });
    expect(favorites.add).toHaveBeenCalledWith(10, 20);
  });

  it('inserts a guide favourite and reports type guide', async () => {
    const { favorites } = fakeFavorites({ id: 20, type: 'guide' });
    const svc = createFavoriteService({ favorites });

    await expect(svc.add(10, 20)).resolves.toEqual({ isFavorite: true, type: 'guide' });
  });

  it('is idempotent — a second add does not insert again', async () => {
    const { favorites } = fakeFavorites();
    const svc = createFavoriteService({ favorites });

    await svc.add(10, 20);
    await svc.add(10, 20);
    expect(favorites.add).toHaveBeenCalledTimes(1);
    expect(await svc.status(10, 20)).toEqual({ isFavorite: true });
  });
});

describe('favoriteService.remove', () => {
  it('removes an existing favourite and flips the status', async () => {
    const { favorites } = fakeFavorites();
    const svc = createFavoriteService({ favorites });

    await svc.add(10, 20);
    await expect(svc.remove(10, 20)).resolves.toEqual({ isFavorite: false });
    expect(await svc.status(10, 20)).toEqual({ isFavorite: false });
  });

  it('is idempotent — removing a non-favourite still succeeds', async () => {
    const { favorites } = fakeFavorites();
    const svc = createFavoriteService({ favorites });

    await expect(svc.remove(10, 20)).resolves.toEqual({ isFavorite: false });
  });

  it('re-adds cleanly after removal (toggle cycle)', async () => {
    const { favorites } = fakeFavorites();
    const svc = createFavoriteService({ favorites });

    await svc.add(10, 20);
    await svc.remove(10, 20);
    await expect(svc.add(10, 20)).resolves.toEqual({ isFavorite: true, type: 'member' });
    expect(await svc.status(10, 20)).toEqual({ isFavorite: true });
  });
});

describe('favoriteService.list', () => {
  it('returns the owner-scoped mixed member/guide list', async () => {
    const { favorites, cards } = fakeFavorites();
    cards.push(
      {
        id: 20,
        type: 'member',
        firstName: 'Ana',
        lastName: 'Rao',
        username: 'ana',
        profileImage: 'https://x/a.jpg',
        coverImage: null,
        headline: null,
        location: { country: { id: 231, code: 'US', name: 'United States' }, state: null, city: 'Austin' },
      },
      {
        id: 30,
        type: 'guide',
        firstName: 'Made',
        lastName: 'Wardana',
        username: 'made',
        profileImage: null,
        coverImage: null,
        headline: 'Local storyteller',
        location: { country: { id: 103, code: 'ID', name: 'Indonesia' }, state: null, city: 'Ubud' },
      },
    );
    const svc = createFavoriteService({ favorites });

    const { favorites: list } = await svc.list(10);
    expect(favorites.findCardsByOwner).toHaveBeenCalledWith(10);
    expect(list).toHaveLength(2);
    expect(list.map((c) => c.type)).toEqual(['member', 'guide']);
  });
});
