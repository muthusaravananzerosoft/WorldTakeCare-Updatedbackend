import { databaseClient } from '../database/client.js';
import type {
  GuideReviewPublic,
  GuideReviewRecord,
  GuideReviewStatus,
} from '../entities/guide-review.types.js';
import type { Page, PageRequest } from './repository.interface.js';

export interface CreateGuideReviewData {
  bookingId: number;
  memberId: number;
  guideId: number;
  rating: number;
  comment: string | null;
}

export interface UpdateGuideReviewData {
  rating?: number | undefined;
  comment?: string | null | undefined;
}

export interface GuideReviewRepository {
  /** Null when a unique review constraint is hit concurrently. */
  create(data: CreateGuideReviewData): Promise<GuideReviewRecord | null>;
  /** Base row without joins — used by service-side ownership/rule checks. */
  findById(id: number): Promise<GuideReviewRecord | null>;
  /** Published review joined with the author's display name. */
  findPublicById(id: number): Promise<GuideReviewPublic | null>;
  findByBookingId(bookingId: number): Promise<GuideReviewRecord | null>;
  findByMemberGuide(memberId: number, guideId: number): Promise<GuideReviewRecord | null>;
  /** Atomic author-owned update; null when id/author no longer matches. */
  updateForMember(
    id: number,
    memberId: number,
    patch: UpdateGuideReviewData,
  ): Promise<GuideReviewRecord | null>;
  /** Author-owned hard delete; false when id/author no longer matches. */
  deleteForMember(id: number, memberId: number): Promise<boolean>;
  /** Published reviews for one guide, newest first. */
  findPageByGuide(guideId: number, request: PageRequest): Promise<Page<GuideReviewPublic>>;
}

interface GuideReviewRow {
  review_id: number | string;
  booking_id: number | string;
  member_id: number | string;
  guide_id: number | string;
  rating: number | string;
  comment: string | null;
  status: GuideReviewStatus;
  created_at: Date | string;
  updated_at: Date | string;
}

interface GuideReviewPublicRow extends GuideReviewRow {
  member_fname: string;
  member_lname: string;
}

const SELECT_COLUMNS = `review_id, booking_id, member_id, guide_id, rating, comment, status, created_at, updated_at`;

const PUBLIC_SELECT = `r.review_id, r.booking_id, r.member_id, r.guide_id, r.rating, r.comment,
    r.status, r.created_at, r.updated_at,
    m.fname AS member_fname, m.lname AS member_lname`;

const PUBLIC_FROM = `FROM guide_reviews r
    JOIN \`user\` m ON m.use_id = r.member_id`;

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapRow(row: GuideReviewRow): GuideReviewRecord {
  return {
    id: Number(row.review_id),
    bookingId: Number(row.booking_id),
    memberId: Number(row.member_id),
    guideId: Number(row.guide_id),
    rating: Number(row.rating),
    comment: row.comment,
    status: row.status,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapPublic(row: GuideReviewPublicRow): GuideReviewPublic {
  return {
    id: Number(row.review_id),
    guideId: Number(row.guide_id),
    rating: Number(row.rating),
    comment: row.comment,
    member: { id: Number(row.member_id), firstName: row.member_fname, lastName: row.member_lname },
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

const isDuplicateKey = (error: unknown) =>
  typeof error === 'object' &&
  error !== null &&
  (error as { code?: string }).code === 'ER_DUP_ENTRY';

export const guideReviewRepository: GuideReviewRepository = {
  async create(data) {
    try {
      const result = await databaseClient.execute(
        `INSERT INTO guide_reviews (booking_id, member_id, guide_id, rating, comment)
         VALUES (?, ?, ?, ?, ?)`,
        [data.bookingId, data.memberId, data.guideId, data.rating, data.comment],
      );
      const created = await this.findById(Number(result.insertId));
      if (!created) throw new Error('Guide review insert failed');
      return created;
    } catch (error) {
      if (isDuplicateKey(error)) return null;
      throw error;
    }
  },

  async findById(id) {
    const rows = await databaseClient.query<GuideReviewRow>(
      `SELECT ${SELECT_COLUMNS} FROM guide_reviews WHERE review_id = ? LIMIT 1`,
      [id],
    );
    const row = rows[0];
    return row ? mapRow(row) : null;
  },

  async findPublicById(id) {
    const rows = await databaseClient.query<GuideReviewPublicRow>(
      `SELECT ${PUBLIC_SELECT} ${PUBLIC_FROM}
        WHERE r.review_id = ? AND r.status = 'published' LIMIT 1`,
      [id],
    );
    const row = rows[0];
    return row ? mapPublic(row) : null;
  },

  async findByBookingId(bookingId) {
    const rows = await databaseClient.query<GuideReviewRow>(
      `SELECT ${SELECT_COLUMNS} FROM guide_reviews WHERE booking_id = ? LIMIT 1`,
      [bookingId],
    );
    const row = rows[0];
    return row ? mapRow(row) : null;
  },

  async findByMemberGuide(memberId, guideId) {
    const rows = await databaseClient.query<GuideReviewRow>(
      `SELECT ${SELECT_COLUMNS} FROM guide_reviews WHERE member_id = ? AND guide_id = ? LIMIT 1`,
      [memberId, guideId],
    );
    const row = rows[0];
    return row ? mapRow(row) : null;
  },

  async updateForMember(id, memberId, patch) {
    const sets: string[] = [];
    const params: (string | number | null)[] = [];
    if (patch.rating !== undefined) {
      sets.push('rating = ?');
      params.push(patch.rating);
    }
    if (patch.comment !== undefined) {
      sets.push('comment = ?');
      params.push(patch.comment);
    }
    if (sets.length === 0) return this.findById(id);

    const result = await databaseClient.execute(
      `UPDATE guide_reviews SET ${sets.join(', ')} WHERE review_id = ? AND member_id = ?`,
      [...params, id, memberId],
    );
    if (result.affectedRows === 0) return null;
    return this.findById(id);
  },

  async deleteForMember(id, memberId) {
    const result = await databaseClient.execute(
      'DELETE FROM guide_reviews WHERE review_id = ? AND member_id = ?',
      [id, memberId],
    );
    return result.affectedRows > 0;
  },

  async findPageByGuide(guideId, request) {
    const params = [guideId];
    const [countRows, rows] = await Promise.all([
      databaseClient.query<{ total: number | string }>(
        `SELECT COUNT(*) AS total FROM guide_reviews r
          WHERE r.guide_id = ? AND r.status = 'published'`,
        params,
      ),
      databaseClient.query<GuideReviewPublicRow>(
        `SELECT ${PUBLIC_SELECT} ${PUBLIC_FROM}
          WHERE r.guide_id = ? AND r.status = 'published'
          ORDER BY r.created_at DESC, r.review_id DESC
          LIMIT ? OFFSET ?`,
        [...params, request.pageSize, (request.page - 1) * request.pageSize],
      ),
    ]);

    return {
      items: rows.map(mapPublic),
      page: request.page,
      pageSize: request.pageSize,
      totalItems: Number(countRows[0]?.total ?? 0),
    };
  },
};
