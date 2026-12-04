import { z } from 'zod';
import { GUIDE_BOOKING_STATUSES } from '../entities/guide-booking.types.js';

const id = z.coerce.number().int().positive('A valid id is required');

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected a date in YYYY-MM-DD format')
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, 'Expected a valid calendar date');

export const guideBookingIdParamSchema = z.object({ id });

export const createGuideBookingBodySchema = z
  .object({
    guideId: z.number().int().positive('A valid guide id is required'),
    startDate: isoDate,
    endDate: isoDate,
    travelers: z.number().int().min(1).max(50).default(1),
    meetingPoint: z.string().trim().min(1).max(160).optional(),
    message: z.string().trim().min(1).max(2000).optional(),
  })
  .refine((value) => value.endDate >= value.startDate, {
    message: 'endDate must be the same as or after startDate',
    path: ['endDate'],
  });

export const listGuideBookingsQuerySchema = z.object({
  status: z.enum(GUIDE_BOOKING_STATUSES).optional(),
  type: z.enum(['sent', 'received', 'all']).default('all'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
