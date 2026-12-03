import { z } from 'zod';

const id = z.coerce.number().int().positive('A valid user id is required');
const page = z.coerce.number().int().min(1).default(1);
const limit = z.coerce.number().int().min(1).max(100).default(20);

export const friendUserIdParamSchema = z.object({ userId: id });

export const sendFriendRequestBodySchema = z.object({
  userId: z.number().int().positive('A valid user id is required'),
});

export const listFriendsQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  online: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
  page,
  limit,
});

export const listFriendRequestsQuerySchema = z.object({ page, limit });
