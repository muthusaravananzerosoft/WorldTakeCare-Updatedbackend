/**
 * Push seam between services and the Socket.io layer. Services depend on
 * this interface (not on socket.io) so they stay testable and transport-free.
 * The no-op default keeps REST + tests working when no socket server runs.
 */
export interface RealtimeNotifier {
  /** Every open socket (device) of a user — room `user:<id>`. */
  toUser(userId: number, event: string, payload: unknown): void;
  /** Every socket of a user except one (e.g. the device that triggered it). */
  toUserExcept(userId: number, exceptSocketId: string, event: string, payload: unknown): void;
  /** One specific socket (WebRTC signaling goes only to the bound call device). */
  toSocket(socketId: string, event: string, payload: unknown): void;
}
