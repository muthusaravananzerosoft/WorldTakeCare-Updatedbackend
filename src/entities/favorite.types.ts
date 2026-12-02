import type { CountryRef, StateRef } from './profile.types.js';

/**
 * Favourites — the legacy `favorites` table (use_id = owner, fuse_id =
 * favourite target). Both members and published guides are valid targets;
 * the card marks which so the frontend can link the right detail page.
 */

export type FavoriteTargetType = 'member' | 'guide';

/** A valid favourite target resolved from the user + guide_profiles tables. */
export interface FavoriteTarget {
  id: number;
  type: FavoriteTargetType;
}

/** One row in the logged-in user's favourites list. */
export interface FavoriteCard {
  /** The favourite target's user id — link to /users/{id} or /guides/{id}. */
  id: number;
  type: FavoriteTargetType;
  firstName: string;
  lastName: string;
  username: string | null;
  profileImage: string | null;
  coverImage: string | null;
  /** Guides only — member cards always null. */
  headline: string | null;
  location: {
    country: CountryRef | null;
    state: StateRef | null;
    /** Guide: baseCity. Member: resolved primary/secondary city. */
    city: string | null;
  };
}
