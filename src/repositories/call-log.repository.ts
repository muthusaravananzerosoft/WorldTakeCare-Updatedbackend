import { databaseClient } from '../database/client.js';
import type {
  CallEndStatus,
  CallHistoryItem,
  CallLogRecord,
  CallStatus,
  CallType,
} from '../entities/call.types.js';

export interface CreateCallLogData {
  callId: string;
  conversationId: number | null;
  callerId: number;
  calleeId: number;
  type: CallType;
  status: CallStatus;
}

export interface FinishCallLogData {
  status: CallEndStatus;
  endReason: string;
  durationSec: number;
}

export interface CallLogRepository {
  create(data: CreateCallLogData): Promise<void>;
  markAnswered(callId: string): Promise<void>;
  finish(callId: string, data: FinishCallLogData): Promise<void>;
  findByCallId(callId: string): Promise<CallLogRecord | null>;
  /** Calls where the user is caller or callee, newest first, `call_log_id < before`. */
  historyForUser(userId: number, before: number | null, limit: number): Promise<CallHistoryItem[]>;
}

interface CallRow {
  call_log_id: number | string;
  call_uuid: string;
  conv_id: number | string | null;
  caller_id: number | string;
  callee_id: number | string;
  call_type: CallType;
  status: CallStatus;
  end_reason: string | null;
  created_at: Date;
  answered_at: Date | null;
  ended_at: Date | null;
  duration_sec: number | string;
}

const COLUMNS = `l.call_log_id, l.call_uuid, l.conv_id, l.caller_id, l.callee_id, l.call_type,
  l.status, l.end_reason, l.created_at, l.answered_at, l.ended_at, l.duration_sec`;

const iso = (d: Date | null) => (d === null ? null : new Date(d).toISOString());

function mapRow(row: CallRow): CallLogRecord {
  return {
    id: Number(row.call_log_id),
    callId: row.call_uuid,
    conversationId: row.conv_id === null ? null : Number(row.conv_id),
    callerId: Number(row.caller_id),
    calleeId: Number(row.callee_id),
    type: row.call_type,
    status: row.status,
    endReason: row.end_reason,
    createdAt: iso(row.created_at)!,
    answeredAt: iso(row.answered_at),
    endedAt: iso(row.ended_at),
    durationSec: Number(row.duration_sec),
  };
}

export const callLogRepository: CallLogRepository = {
  async create(data) {
    await databaseClient.execute(
      `INSERT INTO call_logs (call_uuid, conv_id, caller_id, callee_id, call_type, status)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [data.callId, data.conversationId, data.callerId, data.calleeId, data.type, data.status],
    );
    if (data.status !== 'ringing' && data.status !== 'ongoing') {
      await databaseClient.execute(
        'UPDATE call_logs SET ended_at = CURRENT_TIMESTAMP(3) WHERE call_uuid = ?',
        [data.callId],
      );
    }
  },

  async markAnswered(callId) {
    await databaseClient.execute(
      `UPDATE call_logs SET status = 'ongoing', answered_at = CURRENT_TIMESTAMP(3)
        WHERE call_uuid = ? AND status = 'ringing'`,
      [callId],
    );
  },

  async finish(callId, data) {
    await databaseClient.execute(
      `UPDATE call_logs SET status = ?, end_reason = ?, duration_sec = ?, ended_at = CURRENT_TIMESTAMP(3)
        WHERE call_uuid = ? AND status IN ('ringing', 'ongoing')`,
      [data.status, data.endReason, data.durationSec, callId],
    );
  },

  async findByCallId(callId) {
    const rows = await databaseClient.query<CallRow>(
      `SELECT ${COLUMNS} FROM call_logs l WHERE l.call_uuid = ? LIMIT 1`,
      [callId],
    );
    return rows[0] ? mapRow(rows[0]) : null;
  },

  async historyForUser(userId, before, limit) {
    const rows = await databaseClient.query<
      CallRow & { o_id: number | string; o_fname: string; o_lname: string }
    >(
      `SELECT ${COLUMNS}, u.use_id AS o_id, u.fname AS o_fname, u.lname AS o_lname
         FROM call_logs l
         JOIN \`user\` u ON u.use_id = IF(l.caller_id = ?, l.callee_id, l.caller_id)
        WHERE (l.caller_id = ? OR l.callee_id = ?) AND l.call_log_id < ?
        ORDER BY l.call_log_id DESC LIMIT ?`,
      [userId, userId, userId, before ?? Number.MAX_SAFE_INTEGER, limit],
    );
    return rows.map((r) => {
      const record = mapRow(r);
      return {
        ...record,
        direction: record.callerId === userId ? 'outgoing' : 'incoming',
        otherUser: { id: Number(r.o_id), firstName: r.o_fname, lastName: r.o_lname },
      };
    });
  },
};
