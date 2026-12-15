import { z } from 'zod';

const id = z.coerce.number().int().positive('A valid id is required');

export const notificationIdParamSchema = z.object({ id });

export const listNotificationsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(30),
  after: id.optional(),
});
