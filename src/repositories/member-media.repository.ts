import { databaseClient } from '../database/client.js';
import type { MemberMediaKind, MemberMediaRecord } from '../entities/member-media.types.js';

/** Persistence for member_media — the photo/video gallery shown on member profiles. */

interface MemberMediaRow {
  media_id: number | string;
  user_id: number | string;
  kind: MemberMediaKind;
  url: string;
  mime_type: string;
  size_bytes: number | string;
  created_at: Date;
}

function mapRow(r: MemberMediaRow): MemberMediaRecord {
  return {
    id: Number(r.media_id),
    userId: Number(r.user_id),
    kind: r.kind,
    url: r.url,
    mimeType: r.mime_type,
    sizeBytes: Number(r.size_bytes),
    createdAt: r.created_at.toISOString(),
  };
}

export interface MemberMediaRepository {
  insert(data: {
    userId: number;
    kind: MemberMediaKind;
    url: string;
    mimeType: string;
    sizeBytes: number;
  }): Promise<number>;
  findOwned(id: number, userId: number): Promise<MemberMediaRecord | null>;
  listByUser(
    userId: number,
    options: { kind?: MemberMediaKind | undefined; limit: number; offset: number },
  ): Promise<{ rows: MemberMediaRecord[]; total: number }>;
  delete(id: number): Promise<void>;
}

export const memberMediaRepository: MemberMediaRepository = {
  async insert(data) {
    const result = await databaseClient.execute(
      `INSERT INTO member_media (user_id, kind, url, mime_type, size_bytes)
       VALUES (?, ?, ?, ?, ?)`,
      [data.userId, data.kind, data.url, data.mimeType, data.sizeBytes],
    );
    return Number(result.insertId);
  },

  async findOwned(id, userId) {
    const rows = await databaseClient.query<MemberMediaRow>(
      'SELECT * FROM member_media WHERE media_id = ? AND user_id = ? LIMIT 1',
      [id, userId],
    );
    return rows[0] ? mapRow(rows[0]) : null;
  },

  async listByUser(userId, { kind, limit, offset }) {
    const where = kind ? ' AND kind = ?' : '';
    const args = kind ? [userId, kind] : [userId];
    const rows = await databaseClient.query<MemberMediaRow>(
      `SELECT * FROM member_media WHERE user_id = ?${where}
        ORDER BY created_at DESC, media_id DESC LIMIT ? OFFSET ?`,
      [...args, limit, offset],
    );
    const totals = await databaseClient.query<{ total: number | string }>(
      `SELECT COUNT(*) AS total FROM member_media WHERE user_id = ?${where}`,
      args,
    );
    return { rows: rows.map(mapRow), total: Number(totals[0]?.total ?? 0) };
  },

  async delete(id) {
    await databaseClient.execute('DELETE FROM member_media WHERE media_id = ?', [id]);
  },
};
