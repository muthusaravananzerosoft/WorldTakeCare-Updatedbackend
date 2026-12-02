/** Online state comes from open sockets; last seen is persisted on disconnect. */
export interface PresenceStatus {
  userId: number;
  online: boolean;
  /** ISO time of the last disconnect; null if never seen (or currently online). */
  lastSeenAt: string | null;
}
