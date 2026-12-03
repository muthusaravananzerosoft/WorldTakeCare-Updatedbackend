import type { Request, Response } from 'express';
import { HTTP_STATUS } from '../common/constants/http-status.constants.js';
import { sendSuccess } from '../common/responses/api-response.js';
import { CHAT_EVENTS } from '../realtime/events.js';
import { realtimeGateway } from '../realtime/gateway.js';
import { chatService } from '../services/chat.service.js';
import { friendService } from '../services/friend.service.js';
import { relationshipService } from '../services/relationship.service.js';

const body = <T>(res: Response) => res.locals.validated.body as T;
const params = <T>(res: Response) => res.locals.validated.params as T;
const query = <T>(res: Response) => res.locals.validated.query as T;

/**
 * REST side of chat — history, inbox and a send fallback for clients without
 * a socket (mobile background, tests). Writes made here are pushed over
 * Socket.io exactly like socket writes.
 */
export const chatController = {
  async listConversations(req: Request, res: Response) {
    const q = query<{ page: number; limit: number }>(res);
    sendSuccess(req, res, await chatService.listConversations(req.user!.id, q.page, q.limit));
  },

  async openConversation(req: Request, res: Response) {
    const { userId } = body<{ userId: number }>(res);
    sendSuccess(req, res, await chatService.openDirect(req.user!.id, userId), HTTP_STATUS.OK);
  },

  async listMessages(req: Request, res: Response) {
    const { id } = params<{ id: number }>(res);
    const q = query<{ before?: number; after?: number; limit: number }>(res);
    sendSuccess(req, res, await chatService.getMessages(req.user!.id, id, q));
  },

  async sendMessage(req: Request, res: Response) {
    const { id } = params<{ id: number }>(res);
    const b = body<{ text: string; clientMsgId?: string }>(res);
    const result = await chatService.sendMessage(req.user!.id, { conversationId: id, ...b });
    if (!result.duplicate) {
      realtimeGateway.toUser(result.recipientId, CHAT_EVENTS.MESSAGE_NEW, {
        message: result.message,
      });
      realtimeGateway.toUser(req.user!.id, CHAT_EVENTS.MESSAGE_NEW, { message: result.message });
    }
    sendSuccess(req, res, { message: result.message }, HTTP_STATUS.CREATED);
  },

  async markRead(req: Request, res: Response) {
    const { id } = params<{ id: number }>(res);
    const { messageId } = body<{ messageId?: number }>(res) ?? {};
    const receipt = await chatService.markRead(req.user!.id, id, messageId);
    if (receipt) {
      realtimeGateway.toUser(receipt.otherUserId, CHAT_EVENTS.MESSAGE_READ, receipt);
      realtimeGateway.toUser(receipt.userId, CHAT_EVENTS.MESSAGE_READ, receipt);
    }
    sendSuccess(req, res, { receipt });
  },

  async deleteMessage(req: Request, res: Response) {
    const { id } = params<{ id: number }>(res);
    const result = await chatService.deleteForMe(req.user!.id, id);
    realtimeGateway.toUser(req.user!.id, CHAT_EVENTS.MESSAGE_DELETED, result);
    sendSuccess(req, res, result);
  },

  async unreadCount(req: Request, res: Response) {
    sendSuccess(req, res, await chatService.unreadTotal(req.user!.id));
  },

  async listBlocks(req: Request, res: Response) {
    sendSuccess(req, res, { blocked: await relationshipService.listBlocked(req.user!.id) });
  },

  async block(req: Request, res: Response) {
    const { userId } = body<{ userId: number }>(res);
    // The repository also removes the friendship + pending friend requests both ways.
    const result = await relationshipService.block(req.user!.id, userId);
    await friendService.afterBlock(req.user!.id, userId);
    sendSuccess(req, res, result, HTTP_STATUS.CREATED);
  },

  async unblock(req: Request, res: Response) {
    const { userId } = params<{ userId: number }>(res);
    sendSuccess(req, res, await relationshipService.unblock(req.user!.id, userId));
  },
};
