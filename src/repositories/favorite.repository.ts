import { databaseClient } from '../database/client.js';
import type { FavoriteCard, FavoriteTarget, FavoriteTargetType } from '../entities/favorite.types.js';
import { MEMBER_ROLE_CLAUSE } from './profile.repository.js';

/**
 * Persistence for the favourites list on the legacy `favorites` table
 * (use_id = owner, fuse_id = target user — same shape the PHP wrote).
 * Both members and published guides are valid targets.
 */

interface FavoriteCardRow {
  fuse_id: number;
  target_type: FavoriteTargetType;
  fname: string;
  lname: string;
  username: string | null;
  profile_image: string | null;
  cover_image: string | null;
  headline: string | null;
  base_city: string | null;
  gp_country_id: number | null;
  gp_country_code: string | null;
  gp_country_name: string | null;
  country_id: number | null;
  country_code: string | null;
  country_name: string | null;
  state_id: number | null;
  state_name: string | null;
  city: string | null;
}

export interface FavoriteRepository {
  /** Resolves a favourite-able target: published guide or public member. */
  findTarget(targetId: number): Promise<FavoriteTarget | null>;
  exists(ownerId: number, targetId: number): Promise<boolean>;
  add(ownerId: number, targetId: number): Promise<void>;
  /** True when a favourite row was actually deleted. */
  remove(ownerId: number, targetId: number): Promise<boolean>;
  /** Owner's favourites, newest first, joined with member/guide display data. */
  findCardsByOwner(ownerId: number): Promise<FavoriteCard[]>;
  /** Of targetIds, the ones the owner already favourited (for card flags). */
  findIdsByOwner(ownerId: number, targetIds: number[]): Promise<number[]>;
}

const TARGET_SELECT = `SELECT u.use_id,
       CASE WHEN gp.gp_id IS NOT NULL THEN 'guide' ELSE 'member' END AS target_type
  FROM \`user\` u
  LEFT JOIN guide_profiles gp ON gp.user_id = u.use_id AND gp.profile_status = 'published'
 WHERE u.use_id = ?
   AND u.active = 1 AND u.isdel = 0 AND u.suspend = 0
   AND (gp.gp_id IS NOT NULL
        OR (u.marital_status <> 9 AND ${MEMBER_ROLE_CLAUSE}))`;

const CARDS_SELECT = `SELECT f.fuse_id,
       CASE WHEN gp.gp_id IS NOT NULL THEN 'guide' ELSE 'member' END AS target_type,
       u.fname, u.lname, u.username,
       COALESCE(gp.profile_image_url, u.profile_img) AS profile_image,
       COALESCE(gp.cover_image_url, u.img) AS cover_image,
       gp.headline, gp.base_city,
       gco.con_id AS gp_country_id, gp.country_code AS gp_country_code, gco.name AS gp_country_name,
       CASE WHEN NULLIF(u.fadd1_con_id, 0) IS NOT NULL THEN u.fadd1_con_id
            ELSE NULLIF(u.fadd2_con_id, 0) END AS country_id,
       CASE WHEN NULLIF(u.fadd1_con_id, 0) IS NOT NULL THEN c1.code ELSE c2.code END AS country_code,
       CASE WHEN NULLIF(u.fadd1_con_id, 0) IS NOT NULL THEN c1.name ELSE c2.name END AS country_name,
       CASE WHEN NULLIF(u.fadd1_con_id, 0) IS NOT NULL THEN NULLIF(u.fadd1_sta_id, 0)
            ELSE NULLIF(u.fadd2_sta_id, 0) END AS state_id,
       CASE WHEN NULLIF(u.fadd1_con_id, 0) IS NOT NULL THEN s1.name ELSE s2.name END AS state_name,
       CASE WHEN NULLIF(u.fadd1_con_id, 0) IS NOT NULL THEN NULLIF(u.fadd1_cit_id, '')
            ELSE NULLIF(u.fadd2_cit_id, '') END AS city
  FROM favorites f
  JOIN \`user\` u ON u.use_id = f.fuse_id
  LEFT JOIN guide_profiles gp ON gp.user_id = u.use_id AND gp.profile_status = 'published'
  LEFT JOIN countries gco ON gco.code = gp.country_code
  LEFT JOIN countries c1 ON c1.con_id = u.fadd1_con_id
  LEFT JOIN country_states s1 ON s1.sta_id = u.fadd1_sta_id
  LEFT JOIN countries c2 ON c2.con_id = u.fadd2_con_id
  LEFT JOIN country_states s2 ON s2.sta_id = u.fadd2_sta_id
 WHERE f.use_id = ?
 ORDER BY f.fav_id DESC`;

function mapCard(row: FavoriteCardRow): FavoriteCard {
  const guide = row.target_type === 'guide';
  return {
    id: Number(row.fuse_id),
    type: row.target_type,
    firstName: row.fname,
    lastName: row.lname,
    username: row.username || null,
    profileImage: row.profile_image || null,
    coverImage: row.cover_image || null,
    headline: guide ? row.headline : null,
    location: guide
      ? {
          country: row.gp_country_id
            ? { id: Number(row.gp_country_id), code: row.gp_country_code, name: row.gp_country_name ?? '' }
            : null,
          state: null,
          city: row.base_city,
        }
      : {
          country: row.country_id
            ? { id: Number(row.country_id), code: row.country_code, name: row.country_name ?? '' }
            : null,
          state: row.state_id ? { id: Number(row.state_id), name: row.state_name ?? '' } : null,
          city: row.city,
        },
  };
}

export const favoriteRepository: FavoriteRepository = {
  async findTarget(targetId) {
    const rows = await databaseClient.query<{ use_id: number; target_type: FavoriteTargetType }>(
      `${TARGET_SELECT} LIMIT 1`,
      [targetId],
    );
    const row = rows[0];
    return row ? { id: Number(row.use_id), type: row.target_type } : null;
  },

  async exists(ownerId, targetId) {
    const rows = await databaseClient.query<{ fav_id: number }>(
      'SELECT fav_id FROM favorites WHERE use_id = ? AND fuse_id = ? LIMIT 1',
      [ownerId, targetId],
    );
    return rows.length > 0;
  },

  async add(ownerId, targetId) {
    // INSERT IGNORE is race-safe once the (use_id, fuse_id) UNIQUE KEY from
    // the favorites migration is applied; the service's exists() check
    // covers the normal path meanwhile.
    await databaseClient.query(
      'INSERT IGNORE INTO favorites (use_id, fuse_id) VALUES (?, ?)',
      [ownerId, targetId],
    );
  },

  async remove(ownerId, targetId) {
    const deleted = await databaseClient.execute(
      'DELETE FROM favorites WHERE use_id = ? AND fuse_id = ?',
      [ownerId, targetId],
    );
    return deleted.affectedRows > 0;
  },

  async findCardsByOwner(ownerId) {
    const rows = await databaseClient.query<FavoriteCardRow>(CARDS_SELECT, [ownerId]);
    return rows.map(mapCard);
  },

  async findIdsByOwner(ownerId, targetIds) {
    if (targetIds.length === 0) return [];
    const rows = await databaseClient.query<{ fuse_id: number }>(
      `SELECT fuse_id FROM favorites
        WHERE use_id = ? AND fuse_id IN (${targetIds.map(() => '?').join(', ')})`,
      [ownerId, ...targetIds],
    );
    return rows.map((r) => Number(r.fuse_id));
  },
};
