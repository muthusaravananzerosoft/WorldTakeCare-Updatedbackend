import { z } from 'zod';

/** `?userIds=1,2,3` (max 100). */
export const presenceQuerySchema = z.object({
  userIds: z
    .string()
    .trim()
    .min(1, 'userIds is required')
    .transform((value) => value.split(',').map((v) => Number(v.trim())))
    .pipe(z.array(z.number().int().positive()).min(1).max(100)),
});

export const socketPresenceQuerySchema = z.object({
  userIds: z.array(z.number().int().positive()).min(1).max(100),
});
