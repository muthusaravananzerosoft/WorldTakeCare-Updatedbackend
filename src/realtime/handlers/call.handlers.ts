import type { Socket } from 'socket.io';
import type { CallService } from '../../services/call.service.js';
import {
  socketCallIdSchema,
  socketCallInviteSchema,
  socketIceSchema,
  socketSdpSchema,
} from '../../validators/call.validation.js';
import { CALL_EVENTS } from '../events.js';
import { bindEvent } from '../socket-utils.js';

export function registerCallHandlers(socket: Socket, deps: { calls: CallService }) {
  const { calls } = deps;

  bindEvent(
    socket,
    CALL_EVENTS.INVITE,
    { schema: socketCallInviteSchema, bucket: 'callInvite' },
    (data, { session: s }) => calls.invite(s.user.id, socket.id, data),
  );
  bindEvent(
    socket,
    CALL_EVENTS.RINGING,
    { schema: socketCallIdSchema, bucket: 'callControl' },
    (data, { session: s }) => calls.ringing(s.user.id, data.callId),
  );
  bindEvent(
    socket,
    CALL_EVENTS.ACCEPT,
    { schema: socketCallIdSchema, bucket: 'callControl' },
    (data, { session: s }) => calls.accept(s.user.id, socket.id, data.callId),
  );
  bindEvent(
    socket,
    CALL_EVENTS.REJECT,
    { schema: socketCallIdSchema, bucket: 'callControl' },
    (data, { session: s }) => calls.reject(s.user.id, data.callId),
  );
  bindEvent(
    socket,
    CALL_EVENTS.CANCEL,
    { schema: socketCallIdSchema, bucket: 'callControl' },
    (data, { session: s }) => calls.cancel(s.user.id, data.callId),
  );
  bindEvent(
    socket,
    CALL_EVENTS.END,
    { schema: socketCallIdSchema, bucket: 'callControl' },
    (data, { session: s }) => calls.end(s.user.id, data.callId),
  );
  bindEvent(
    socket,
    CALL_EVENTS.BUSY,
    { schema: socketCallIdSchema, bucket: 'callControl' },
    (data, { session: s }) => calls.busy(s.user.id, data.callId),
  );

  bindEvent(
    socket,
    CALL_EVENTS.OFFER,
    { schema: socketSdpSchema, bucket: 'signal' },
    (data, { session: s }) => calls.relay(s.user.id, socket.id, CALL_EVENTS.OFFER, data),
  );
  bindEvent(
    socket,
    CALL_EVENTS.ANSWER,
    { schema: socketSdpSchema, bucket: 'signal' },
    (data, { session: s }) => calls.relay(s.user.id, socket.id, CALL_EVENTS.ANSWER, data),
  );
  bindEvent(
    socket,
    CALL_EVENTS.ICE,
    { schema: socketIceSchema, bucket: 'signal' },
    (data, { session: s }) => calls.relay(s.user.id, socket.id, CALL_EVENTS.ICE, data),
  );
}
