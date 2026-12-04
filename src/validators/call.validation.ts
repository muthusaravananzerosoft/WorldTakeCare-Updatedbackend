import { z } from 'zod';
import { CALL_TYPES } from '../entities/call.types.js';

export const callIdSchema = z.uuid('callId must be a UUID');

export const callHistoryQuerySchema = z.object({
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

export const socketCallInviteSchema = z.object({
  toUserId: z.number().int().positive(),
  type: z.enum(CALL_TYPES).default('video'),
});

export const socketCallIdSchema = z.object({ callId: callIdSchema });

/** RTCSessionDescriptionInit — size-capped so the relay can't be abused for bulk data. */
export const socketSdpSchema = z.object({
  callId: callIdSchema,
  sdp: z.object({
    type: z.enum(['offer', 'answer', 'pranswer', 'rollback']),
    sdp: z.string().max(30_000).optional(),
  }),
});

/** RTCIceCandidateInit (null candidate = end of candidates). */
export const socketIceSchema = z.object({
  callId: callIdSchema,
  candidate: z
    .object({
      candidate: z.string().max(2_000).optional(),
      sdpMid: z.string().max(64).nullable().optional(),
      sdpMLineIndex: z.number().int().min(0).max(255).nullable().optional(),
      usernameFragment: z.string().max(256).nullable().optional(),
    })
    .nullable(),
});
