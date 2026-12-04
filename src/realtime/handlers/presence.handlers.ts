import type { Socket } from 'socket.io';
import type { PresenceService } from '../../services/presence.service.js';
import { socketPresenceQuerySchema } from '../../validators/presence.validation.js';
import { PRESENCE_EVENTS } from '../events.js';
import { bindEvent } from '../socket-utils.js';

export function registerPresenceHandlers(socket: Socket, deps: { presence: PresenceService }) {
  bindEvent(
    socket,
    PRESENCE_EVENTS.QUERY,
    { schema: socketPresenceQuerySchema, bucket: 'query' },
    async (data, { session: s }) => ({
      statuses: await deps.presence.statusesFor(s.user.id, data.userIds),
    }),
  );
}
