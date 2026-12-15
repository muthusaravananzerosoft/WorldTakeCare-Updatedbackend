import type { Request, Response } from 'express';
import { sendSuccess } from '../common/responses/api-response.js';
import type { NotificationListQuery } from '../entities/notification.types.js';
import { notificationService } from '../services/notification.service.js';

const params = <T>(res: Response) => res.locals.validated.params as T;
const query = <T>(res: Response) => res.locals.validated.query as T;

export const notificationController = {
  async list(req: Request, res: Response) {
    sendSuccess(req, res, await notificationService.list(req.user!.id, query<NotificationListQuery>(res)));
  },

  async unreadCount(req: Request, res: Response) {
    sendSuccess(req, res, await notificationService.unreadCount(req.user!.id));
  },

  async markRead(req: Request, res: Response) {
    const { id } = params<{ id: number }>(res);
    sendSuccess(req, res, await notificationService.markRead(req.user!.id, id));
  },

  async markAllRead(req: Request, res: Response) {
    sendSuccess(req, res, await notificationService.markAllRead(req.user!.id));
  },
};
