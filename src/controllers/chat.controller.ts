import type { Request, Response } from 'express';
import { HTTP_STATUS } from '../common/constants/http-status.constants.js';
import { sendSuccess } from '../common/responses/api-response.js';
import { AppError } from '../common/errors/app-error.js';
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
    const b = body<{ text?: string; attachmentId?: number; clientMsgId?: string }>(res);
    const result = await chatService.sendMessage(req.user!.id, { conversationId: id, ...b });
    if (!result.duplicate) {
      realtimeGateway.toUser(result.recipientId, CHAT_EVENTS.MESSAGE_NEW, {
        message: result.message,
      });
      realtimeGateway.toUser(req.user!.id, CHAT_EVENTS.MESSAGE_NEW, { message: result.message });
    }
    sendSuccess(req, res, { message: result.message }, HTTP_STATUS.CREATED);
  },

  async uploadAttachment(req: Request, res: Response) {
    const { id } = params<{ id: number }>(res);
    if (!req.file) throw AppError.badRequest('No file uploaded');
    sendSuccess(
      req,
      res,
      await chatService.uploadAttachment(req.user!.id, id, req.file),
      HTTP_STATUS.CREATED,
    );
  },

  /** Streams the attachment file — membership already verified by the service. */
  async downloadAttachment(req: Request, res: Response) {
    const { id } = params<{ id: number }>(res);
    const { attachment, path } = await chatService.openAttachment(req.user!.id, id);
    res.setHeader('Content-Type', attachment.mimeType);
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${attachment.fileName.replace(/"/g, '')}"`,
    );
    res.setHeader('Content-Length', attachment.sizeBytes);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(path);
  },

  async editMessage(req: Request, res: Response) {
    const { id } = params<{ id: number }>(res);
    const { text } = body<{ text: string }>(res);
    const result = await chatService.editMessage(req.user!.id, id, text);
    realtimeGateway.toUser(result.otherUserId, CHAT_EVENTS.MESSAGE_EDITED, {
      message: result.message,
    });
    realtimeGateway.toUser(req.user!.id, CHAT_EVENTS.MESSAGE_EDITED, { message: result.message });
    sendSuccess(req, res, result);
  },

  async deleteForEveryone(req: Request, res: Response) {
    const { id } = params<{ id: number }>(res);
    const result = await chatService.deleteForEveryone(req.user!.id, id);
    realtimeGateway.toUser(result.otherUserId, CHAT_EVENTS.MESSAGE_DELETED, {
      messageId: id,
      conversationId: result.conversationId,
      forAll: true,
    });
    realtimeGateway.toUser(req.user!.id, CHAT_EVENTS.MESSAGE_DELETED, {
      messageId: id,
      conversationId: result.conversationId,
      forAll: true,
    });
    sendSuccess(req, res, result);
  },

  async setReaction(req: Request, res: Response) {
    const { id } = params<{ id: number }>(res);
    const { emoji } = body<{ emoji: string }>(res);
    const result = await chatService.setReaction(req.user!.id, id, emoji);
    realtimeGateway.toUser(result.otherUserId, CHAT_EVENTS.MESSAGE_REACTION, result);
    realtimeGateway.toUser(req.user!.id, CHAT_EVENTS.MESSAGE_REACTION, result);
    sendSuccess(req, res, result);
  },

  async removeReaction(req: Request, res: Response) {
    const { id } = params<{ id: number }>(res);
    const result = await chatService.removeReaction(req.user!.id, id);
    realtimeGateway.toUser(result.otherUserId, CHAT_EVENTS.MESSAGE_REACTION, result);
    realtimeGateway.toUser(req.user!.id, CHAT_EVENTS.MESSAGE_REACTION, result);
    sendSuccess(req, res, result);
  },

  async searchMessages(req: Request, res: Response) {
    const { id } = params<{ id: number }>(res);
    const q = query<{ q: string; before?: number; limit: number }>(res);
    sendSuccess(req, res, await chatService.searchMessages(req.user!.id, id, q.q, q));
  },

  async listPins(req: Request, res: Response) {
    const { id } = params<{ id: number }>(res);
    sendSuccess(req, res, await chatService.listPins(req.user!.id, id));
  },

  async pinMessage(req: Request, res: Response) {
    const { id } = params<{ id: number }>(res);
    const { messageId } = body<{ messageId: number }>(res);
    const result = await chatService.pinMessage(req.user!.id, id, messageId);
    realtimeGateway.toUser(result.otherUserId, CHAT_EVENTS.MESSAGE_PINNED, result);
    realtimeGateway.toUser(req.user!.id, CHAT_EVENTS.MESSAGE_PINNED, result);
    sendSuccess(req, res, result);
  },

  async unpinMessage(req: Request, res: Response) {
    const { id } = params<{ id: number }>(res);
    const { messageId } = body<{ messageId: number }>(res);
    const result = await chatService.unpinMessage(req.user!.id, id, messageId);
    realtimeGateway.toUser(result.otherUserId, CHAT_EVENTS.MESSAGE_UNPINNED, result);
    realtimeGateway.toUser(req.user!.id, CHAT_EVENTS.MESSAGE_UNPINNED, result);
    sendSuccess(req, res, result);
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

  /** Clear the conversation for the requester only; other participants keep it. */
  async deleteConversation(req: Request, res: Response) {
    const { id } = params<{ id: number }>(res);
    const result = await chatService.deleteConversation(req.user!.id, id);
    realtimeGateway.toUser(req.user!.id, CHAT_EVENTS.CONVERSATION_DELETED, {
      conversationId: id,
    });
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
