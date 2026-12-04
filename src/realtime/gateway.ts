import type { Server } from 'socket.io';
import type { RealtimeNotifier } from '../entities/realtime.types.js';

export const userRoom = (userId: number) => `user:${userId}`;

/**
 * Holds the Socket.io server once it is attached so REST controllers and
 * services can push events. Before attach (tests, CLI scripts) every call is a
 * no-op. With the Redis adapter added later, these emits fan out across
 * instances automatically.
 */
class RealtimeGateway implements RealtimeNotifier {
  private io: Server | null = null;

  attach(io: Server) {
    this.io = io;
  }

  detach() {
    this.io = null;
  }

  toUser(userId: number, event: string, payload: unknown) {
    this.io?.to(userRoom(userId)).emit(event, payload);
  }

  toUserExcept(userId: number, exceptSocketId: string, event: string, payload: unknown) {
    this.io?.to(userRoom(userId)).except(exceptSocketId).emit(event, payload);
  }

  toSocket(socketId: string, event: string, payload: unknown) {
    this.io?.to(socketId).emit(event, payload);
  }
}

export const realtimeGateway = new RealtimeGateway();
