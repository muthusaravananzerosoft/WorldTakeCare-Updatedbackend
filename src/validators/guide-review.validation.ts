import { z } from 'zod';

const id = z.coerce.number().int().positive('A valid id is required');
const rating = z.number().int().min(1, 'Rating must be between 1 and 5').max(5, 'Rating must be between 1 and 5');
const comment = z.string().trim().min(1).max(2000);

export const guideReviewIdParamSchema = z.object({ id });

export const createGuideReviewBodySchema = z.object({
  bookingId: z.number().int().positive('A valid booking id is required'),
  rating,
  comment: comment.optional(),
});

export const updateGuideReviewBodySchema = z
  .object({
    rating: rating.optional(),
    comment: comment.nullable().optional(),
  })
  .refine((value) => value.rating !== undefined || value.comment !== undefined, {
    message: 'Provide rating or comment to update',
  });

export const listGuideReviewsQuerySchema = z.object({
  guideId: z.coerce.number().int().positive('A valid guide id is required'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});
