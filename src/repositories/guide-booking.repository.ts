import { databaseClient } from '../database/client.js';
import type {
  GuideBookingDetail,
  GuideBookingListFilters,
  GuideBookingRecord,
  GuideBookingStatus,
} from '../entities/guide-booking.types.js';
import type { Page, PageRequest } from './repository.interface.js';

export interface CreateGuideBookingData {
  memberId: number;
  guideId: number;
  startDate: string;
  endDate: string;
  travelers: number;
  meetingPoint: string | null;
  message: string | null;
}

export interface GuideBookingRepository {
  create(data: CreateGuideBookingData): Promise<GuideBookingRecord>;
  /** Base row without joins — used by service-side rule checks. */
  findById(id: number): Promise<GuideBookingRecord | null>;
  /** Row joined with member/guide display names. */
  findDetailById(id: number): Promise<GuideBookingDetail | null>;
  /** Existing pending/accepted request for the same pair whose dates overlap. */
  findActiveOverlap(
    memberId: number,
    guideId: number,
    startDate: string,
    endDate: string,
  ): Promise<GuideBookingRecord | null>;
  /** Atomic status transition; null when the current status no longer matches. */
  setStatusIfCurrent(
    id: number,
    status: GuideBookingStatus,
    currentStatuses: readonly GuideBookingStatus[],
  ): Promise<GuideBookingRecord | null>;
  /** Rows where the user is the member or the guide, filtered + paginated. */
  findPageByUser(
    userId: number,
    filters: GuideBookingListFilters,
    request: PageRequest,
  ): Promise<Page<GuideBookingDetail>>;
}

interface GuideBookingRow {
  booking_id: number | string;
  member_id: number | string;
  guide_id: number | string;
  start_date: Date | string;
  end_date: Date | string;
  travelers: number | string;
  meeting_point: string | null;
  message: string | null;
  status: GuideBookingStatus;
  requested_at: Date | string;
  responded_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface GuideBookingDetailRow extends GuideBookingRow {
  member_fname: string;
  member_lname: string;
  guide_fname: string;
  guide_lname: string;
}

const SELECT_COLUMNS = `booking_id, member_id, guide_id, start_date, end_date,
    travelers, meeting_point, message, status, requested_at, responded_at, created_at, updated_at`;

const DETAIL_SELECT = `b.booking_id, b.member_id, b.guide_id, b.start_date, b.end_date,
    b.travelers, b.meeting_point, b.message, b.status,
    b.requested_at, b.responded_at, b.created_at, b.updated_at,
    m.fname AS member_fname, m.lname AS member_lname,
    g.fname AS guide_fname, g.lname AS guide_lname`;

const DETAIL_JOINS = `FROM guide_bookings b
    JOIN \`user\` m ON m.use_id = b.member_id
    JOIN \`user\` g ON g.use_id = b.guide_id`;

type SqlParam = string | number;

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toDateString(value: Date | string): string {
  return value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10);
}

function mapRow(row: GuideBookingRow): GuideBookingRecord {
  return {
    id: Number(row.booking_id),
    memberId: Number(row.member_id),
    guideId: Number(row.guide_id),
    startDate: toDateString(row.start_date),
    endDate: toDateString(row.end_date),
    travelers: Number(row.travelers),
    meetingPoint: row.meeting_point,
    message: row.message,
    status: row.status,
    requestedAt: toIso(row.requested_at),
    respondedAt: row.responded_at === null ? null : toIso(row.responded_at),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapDetail(row: GuideBookingDetailRow): GuideBookingDetail {
  return {
    ...mapRow(row),
    member: { id: Number(row.member_id), firstName: row.member_fname, lastName: row.member_lname },
    guide: { id: Number(row.guide_id), firstName: row.guide_fname, lastName: row.guide_lname },
  };
}

export const guideBookingRepository: GuideBookingRepository = {
  async create(data) {
    const result = await databaseClient.execute(
      `INSERT INTO guide_bookings
         (member_id, guide_id, start_date, end_date, travelers, meeting_point, message)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        data.memberId,
        data.guideId,
        data.startDate,
        data.endDate,
        data.travelers,
        data.meetingPoint,
        data.message,
      ],
    );
    const created = await this.findById(Number(result.insertId));
    if (!created) throw new Error('Guide booking insert failed');
    return created;
  },

  async findById(id) {
    const rows = await databaseClient.query<GuideBookingRow>(
      `SELECT ${SELECT_COLUMNS} FROM guide_bookings WHERE booking_id = ? LIMIT 1`,
      [id],
    );
    const row = rows[0];
    return row ? mapRow(row) : null;
  },

  async findDetailById(id) {
    const rows = await databaseClient.query<GuideBookingDetailRow>(
      `SELECT ${DETAIL_SELECT} ${DETAIL_JOINS} WHERE b.booking_id = ? LIMIT 1`,
      [id],
    );
    const row = rows[0];
    return row ? mapDetail(row) : null;
  },

  async findActiveOverlap(memberId, guideId, startDate, endDate) {
    const rows = await databaseClient.query<GuideBookingRow>(
      `SELECT ${SELECT_COLUMNS} FROM guide_bookings
        WHERE member_id = ? AND guide_id = ?
          AND status IN ('pending', 'accepted')
          AND start_date <= ? AND end_date >= ?
        ORDER BY booking_id DESC LIMIT 1`,
      [memberId, guideId, endDate, startDate],
    );
    const row = rows[0];
    return row ? mapRow(row) : null;
  },

  async setStatusIfCurrent(id, status, currentStatuses) {
    const placeholders = currentStatuses.map(() => '?').join(', ');
    const result = await databaseClient.execute(
      `UPDATE guide_bookings
          SET status = ?, responded_at = CURRENT_TIMESTAMP
        WHERE booking_id = ? AND status IN (${placeholders})`,
      [status, id, ...currentStatuses],
    );
    if (result.affectedRows === 0) return null;
    return this.findById(id);
  },

  async findPageByUser(userId, filters, request) {
    const where: string[] = ['(b.member_id = ? OR b.guide_id = ?)'];
    const params: SqlParam[] = [userId, userId];

    if (filters.status) {
      where.push('b.status = ?');
      params.push(filters.status);
    }
    if (filters.type === 'sent') {
      where.push('b.member_id = ?');
      params.push(userId);
    } else if (filters.type === 'received') {
      where.push('b.guide_id = ?');
      params.push(userId);
    }

    const clause = where.join(' AND ');
    const [countRows, rows] = await Promise.all([
      databaseClient.query<{ total: number | string }>(
        `SELECT COUNT(*) AS total FROM guide_bookings b WHERE ${clause}`,
        params,
      ),
      databaseClient.query<GuideBookingDetailRow>(
        `SELECT ${DETAIL_SELECT} ${DETAIL_JOINS}
          WHERE ${clause}
          ORDER BY b.requested_at DESC, b.booking_id DESC
          LIMIT ? OFFSET ?`,
        [...params, request.pageSize, (request.page - 1) * request.pageSize],
      ),
    ]);

    return {
      items: rows.map(mapDetail),
      page: request.page,
      pageSize: request.pageSize,
      totalItems: Number(countRows[0]?.total ?? 0),
    };
  },
};
