import { USER_ROLES } from '../common/constants/auth.constants.js';
import { AppError } from '../common/errors/app-error.js';
import type {
  CreateGuideBookingInput,
  GuideBookingDetail,
  GuideBookingListFilters,
} from '../entities/guide-booking.types.js';
import type { GuideProfileRepository } from '../repositories/guide-profile.repository.js';
import type { PageRequest } from '../repositories/repository.interface.js';
import {
  guideBookingRepository,
  type GuideBookingRepository,
} from '../repositories/guide-booking.repository.js';
import { guideProfileRepository } from '../repositories/guide-profile.repository.js';
import type { AuthUser } from '../middleware/auth.middleware.js';

export interface GuideBookingServiceDeps {
  bookings: GuideBookingRepository;
  guides: Pick<GuideProfileRepository, 'findPublicById'>;
}

export function createGuideBookingService(deps: GuideBookingServiceDeps) {
  const { bookings, guides } = deps;

  const requireDetail = async (id: number): Promise<GuideBookingDetail> => {
    const detail = await bookings.findDetailById(id);
    if (!detail) throw AppError.notFound('Booking not found');
    return detail;
  };

  return {
    /**
     * Member → guide booking request. The guide is implicit recipient: only
     * that guide can accept or decline the pending row.
     */
    async create(requester: AuthUser, input: CreateGuideBookingInput): Promise<GuideBookingDetail> {
      if (requester.role !== USER_ROLES.MEMBER) {
        throw AppError.forbidden('Only members can send guide booking requests');
      }
      if (input.guideId === requester.id) {
        throw AppError.badRequest('You cannot send a booking request to yourself');
      }

      const guide = await guides.findPublicById(input.guideId);
      if (!guide) throw AppError.notFound('Guide not found or not available for booking');
      if (guide.maxGroupSize !== null && input.travelers > guide.maxGroupSize) {
        throw AppError.badRequest(`This guide accepts up to ${guide.maxGroupSize} travellers`);
      }

      const overlap = await bookings.findActiveOverlap(
        requester.id,
        input.guideId,
        input.startDate,
        input.endDate,
      );
      if (overlap) {
        throw AppError.conflict('You already have a pending or accepted booking with this guide for overlapping dates');
      }

      const created = await bookings.create({
        memberId: requester.id,
        guideId: input.guideId,
        startDate: input.startDate,
        endDate: input.endDate,
        travelers: input.travelers,
        meetingPoint: input.meetingPoint ?? null,
        message: input.message ?? null,
      });
      return requireDetail(created.id);
    },

    /** Guide response — only the addressed guide, only while pending. */
    async respond(id: number, userId: number, action: 'accept' | 'decline'): Promise<GuideBookingDetail> {
      const booking = await bookings.findById(id);
      if (!booking || booking.guideId !== userId) throw AppError.notFound('Booking not found');
      if (booking.status !== 'pending') {
        throw AppError.conflict(`This booking request was already ${booking.status}`);
      }

      const status = action === 'accept' ? 'accepted' : 'declined';
      const updated = await bookings.setStatusIfCurrent(id, status, ['pending']);
      if (!updated) throw AppError.conflict('This booking request was already answered');
      return requireDetail(id);
    },

    /** Member cancellation — allowed while the request is pending or after acceptance. */
    async cancel(id: number, userId: number): Promise<GuideBookingDetail> {
      const booking = await bookings.findById(id);
      if (!booking || booking.memberId !== userId) throw AppError.notFound('Booking not found');
      if (booking.status !== 'pending' && booking.status !== 'accepted') {
        throw AppError.conflict(`This booking request was already ${booking.status}`);
      }

      const updated = await bookings.setStatusIfCurrent(id, 'cancelled', ['pending', 'accepted']);
      if (!updated) throw AppError.conflict('This booking can no longer be cancelled');
      return requireDetail(id);
    },

    async list(userId: number, filters: GuideBookingListFilters, request: PageRequest) {
      const page = await bookings.findPageByUser(userId, filters, request);
      return {
        bookings: page.items,
        page: page.page,
        limit: page.pageSize,
        total: page.totalItems,
        totalPages: Math.ceil(page.totalItems / page.pageSize),
      };
    },

    async getById(id: number, userId: number): Promise<GuideBookingDetail> {
      const detail = await requireDetail(id);
      if (detail.memberId !== userId && detail.guideId !== userId) {
        throw AppError.notFound('Booking not found');
      }
      return detail;
    },
  };
}

export type GuideBookingService = ReturnType<typeof createGuideBookingService>;

export const guideBookingService = createGuideBookingService({
  bookings: guideBookingRepository,
  guides: guideProfileRepository,
});
