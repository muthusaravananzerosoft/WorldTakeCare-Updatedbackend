/** One-to-one WebRTC call domain types (signaling over Socket.io). */
import type { ChatParty } from './chat.types.js';

export const CALL_TYPES = ['video', 'audio'] as const;
export type CallType = (typeof CALL_TYPES)[number];

export const CALL_STATUSES = [
  'ringing',
  'ongoing',
  'completed',
  'missed',
  'rejected',
  'cancelled',
  'busy',
  'failed',
] as const;
export type CallStatus = (typeof CALL_STATUSES)[number];

/** Terminal statuses written when a call finishes. */
export type CallEndStatus = Exclude<CallStatus, 'ringing' | 'ongoing'>;

export interface CallLogRecord {
  id: number;
  callId: string;
  conversationId: number | null;
  callerId: number;
  calleeId: number;
  type: CallType;
  status: CallStatus;
  endReason: string | null;
  createdAt: string;
  answeredAt: string | null;
  endedAt: string | null;
  durationSec: number;
}

/** Row of GET /calls/history (viewer-relative). */
export interface CallHistoryItem extends CallLogRecord {
  direction: 'outgoing' | 'incoming';
  otherUser: ChatParty;
}

export interface CallHistoryPage {
  calls: CallHistoryItem[];
  nextCursor: number | null;
}

export interface IceServer {
  urls: string[];
  username?: string;
  credential?: string;
}
