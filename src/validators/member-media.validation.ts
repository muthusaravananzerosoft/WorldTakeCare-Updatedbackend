import { z } from 'zod';

export const memberMediaQuerySchema = z.object({
  kind: z.enum(['image', 'video']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(60).default(30),
});

export const memberMediaIdParamSchema = z.object({
  mediaId: z.coerce.number().int().positive(),
});
