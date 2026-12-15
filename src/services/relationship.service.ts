import { ERROR_CODES } from '../common/constants/error-codes.constants.js';
import { HTTP_STATUS } from '../common/constants/http-status.constants.js';
import { AppError } from '../common/errors/app-error.js';
import type { ChatParty } from '../entities/chat.types.js';
import {
  relationshipRepository,
  type RelationshipRepository,
} from '../repositories/relationship.repository.js';

export type InteractionDenial = 'self' | 'user_not_found' | 'not_connected' | 'blocked';

export interface RelationshipServiceDeps {
  relationships: RelationshipRepository;
}

const DENIAL_MESSAGES: Record<InteractionDenial, string> = {
  self: 'You cannot chat with yourself',
  user_not_found: 'User not found',
  not_connected: 'You can only chat with your friends or connected guides',
  blocked: 'Chat is not available with this member',
};

/**
 * Single rule for chat + calls: both accounts active, an accepted guide
 * connection OR a friendship exists, and nobody blocked the other.
 */
export function createRelationshipService({ relationships }: RelationshipServiceDeps) {
  const service = {
    async check(
      userId: number,
      otherUserId: number,
    ): Promise<
      { allowed: true; other: ChatParty } | { allowed: false; reason: InteractionDenial }
    > {
      if (userId === otherUserId) return { allowed: false, reason: 'self' };
      const other = await relationships.findActiveParty(otherUserId);
      if (!other) return { allowed: false, reason: 'user_not_found' };
      const [connected, blocked] = await Promise.all([
        relationships.areConnected(userId, otherUserId),
        relationships.isBlockedEitherWay(userId, otherUserId),
      ]);
      if (blocked) return { allowed: false, reason: 'blocked' };
      if (!connected) return { allowed: false, reason: 'not_connected' };
      return { allowed: true, other };
    },

    /** Throws 404 / 403 CHAT_NOT_ALLOWED; returns the other user's public info. */
    async assertCanInteract(userId: number, otherUserId: number): Promise<ChatParty> {
      const result = await service.check(userId, otherUserId);
      if (result.allowed) return result.other;
      if (result.reason === 'user_not_found')
        throw AppError.notFound(DENIAL_MESSAGES.user_not_found);
      if (result.reason === 'self') throw AppError.badRequest(DENIAL_MESSAGES.self);
      throw new AppError(
        HTTP_STATUS.FORBIDDEN,
        ERROR_CODES.CHAT_NOT_ALLOWED,
        DENIAL_MESSAGES[result.reason],
      );
    },

    async canInteract(userId: number, otherUserId: number): Promise<boolean> {
      return (await service.check(userId, otherUserId)).allowed;
    },

    connectedUserIds(userId: number) {
      return relationships.connectedUserIds(userId);
    },

    findActiveParty(userId: number) {
      return relationships.findActiveParty(userId);
    },

    async block(userId: number, targetId: number) {
      if (userId === targetId) throw AppError.badRequest('You cannot block yourself');
      const target = await relationships.findActiveParty(targetId);
      if (!target) throw AppError.notFound('User not found');
      await relationships.block(userId, targetId);
      return { blocked: true, user: target };
    },

    async unblock(userId: number, targetId: number) {
      await relationships.unblock(userId, targetId);
      return { blocked: false, userId: targetId };
    },

    listBlocked(userId: number) {
      return relationships.listBlocked(userId);
    },
  };
  return service;
}

export type RelationshipService = ReturnType<typeof createRelationshipService>;

export const relationshipService = createRelationshipService({
  relationships: relationshipRepository,
});
