import type { PresenceStatus } from '../entities/presence.types.js';
import {
  presenceRepository,
  type PresenceRepository,
} from '../repositories/presence.repository.js';
import { relationshipService, type RelationshipService } from './relationship.service.js';

export interface PresenceServiceDeps {
  presence: PresenceRepository;
  relationships: RelationshipService;
}

/**
 * Online = at least one open socket. Kept in process memory, which is correct
 * for a single API instance. When the API is scaled to several instances, add
 * `@socket.io/redis-adapter` in socket-server.ts and move this map to Redis
 * (e.g. a SET per user with socket ids) — the service API stays the same.
 */
export function createPresenceService({ presence, relationships }: PresenceServiceDeps) {
  const sockets = new Map<number, Set<string>>();
  const isOnline = (userId: number) => (sockets.get(userId)?.size ?? 0) > 0;

  return {
    /** Returns true when this is the user's first socket (they just came online). */
    connect(userId: number, socketId: string): boolean {
      let set = sockets.get(userId);
      const first = !set || set.size === 0;
      if (!set) {
        set = new Set();
        sockets.set(userId, set);
      }
      set.add(socketId);
      return first;
    },

    /** Returns true when the user's last socket closed (they just went offline). */
    disconnect(userId: number, socketId: string): boolean {
      const set = sockets.get(userId);
      if (!set) return false;
      set.delete(socketId);
      if (set.size > 0) return false;
      sockets.delete(userId);
      return true;
    },

    isOnline,

    onlineCount(): number {
      return sockets.size;
    },

    async recordLastSeen(userId: number): Promise<string> {
      return presence.touchLastSeen(userId);
    },

    /** Status only for users the viewer is connected with (privacy); others are omitted. */
    async statusesFor(viewerId: number, userIds: number[]): Promise<PresenceStatus[]> {
      const unique = [...new Set(userIds)].filter((id) => id !== viewerId);
      if (unique.length === 0) return [];
      const allowed = new Set(await relationships.connectedUserIds(viewerId));
      const visible = unique.filter((id) => allowed.has(id));
      const lastSeen = await presence.findLastSeen(visible.filter((id) => !isOnline(id)));
      return visible.map((id) => ({
        userId: id,
        online: isOnline(id),
        lastSeenAt: isOnline(id) ? null : (lastSeen.get(id) ?? null),
      }));
    },
  };
}

export type PresenceService = ReturnType<typeof createPresenceService>;

export const presenceService = createPresenceService({
  presence: presenceRepository,
  relationships: relationshipService,
});
