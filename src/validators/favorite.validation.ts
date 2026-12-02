import { z } from 'zod';

/** PUT/DELETE/GET /favorites/:userId — favourite target path param. */
export const favoriteTargetParamSchema = z.object({
  userId: z.coerce.number().int().positive('User id must be a positive integer'),
});
