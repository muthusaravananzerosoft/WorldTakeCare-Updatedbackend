import { USER_ROLES } from '../common/constants/auth.constants.js';
import { AppError } from '../common/errors/app-error.js';
import type {
  CreateGuideReviewInput,
  GuideReviewPublic,
  UpdateGuideReviewInput,
} from '../entities/guide-review.types.js';
import type { AuthUser } from '../middleware/auth.middleware.js';
import type { GuideBookingRepository } from '../repositories/guide-booking.repository.js';
import { guideBookingRepository } from '../repositories/guide-booking.repository.js';
import type { GuideProfileRepository } from '../repositories/guide-profile.repository.js';
import { guideProfileRepository } from '../repositories/guide-profile.repository.js';
import {
  guideReviewRepository,
  type GuideReviewRepository,
} from '../repositories/guide-review.repository.js';
import type { PageRequest } from '../repositories/repository.interface.js';

export interface GuideReviewServiceDeps {
  reviews: GuideReviewRepository;
  bookings: Pick<GuideBookingRepository, 'findById'>;
  guides: Pick<GuideProfileRepository, 'findPublicById'>;
  now?: () => Date;
}

export function createGuideReviewService(deps: GuideReviewServiceDeps) {
  const { bookings, guides, reviews } = deps;
  const now = deps.now ?? (() => new Date());

  const requirePublic = async (id: number): Promise<GuideReviewPublic> => {
    const review = await reviews.findPublicById(id);
    if (!review) throw AppError.notFound('Review not found');
    return review;
  };

  return {
    /**
     * Review creation is anchored to a booking id: member/guide identity is
     * derived server-side and can never be supplied by the request body.
     */
    async create(requester: AuthUser, input: CreateGuideReviewInput): Promise<GuideReviewPublic> {
      if (requester.role !== USER_ROLES.MEMBER) {
        throw AppError.forbidden('Only members can review guides');
      }

      const booking = await bookings.findById(input.bookingId);
      if (!booking || booking.memberId !== requester.id) {
        throw AppError.notFound('Booking not found');
      }
      if (booking.status !== 'accepted') {
        throw AppError.conflict('Only accepted bookings can be reviewed');
      }

      const today = now().toISOString().slice(0, 10);
      if (booking.endDate > today) {
        throw AppError.conflict('You can review this guide once the booking end date has arrived');
      }

      const existing = await reviews.findByMemberGuide(booking.memberId, booking.guideId);
      if (existing) throw AppError.conflict('You have already reviewed this guide');
      const bookingReview = await reviews.findByBookingId(booking.id);
      if (bookingReview) throw AppError.conflict('This booking has already been reviewed');

      const created = await reviews.create({
        bookingId: booking.id,
        memberId: booking.memberId,
        guideId: booking.guideId,
        rating: input.rating,
        comment: input.comment ?? null,
      });
      if (!created) throw AppError.conflict('You have already reviewed this guide');
      return requirePublic(created.id);
    },

    /** Public guide review page — only published reviews are returned. */
    async listByGuide(guideId: number, request: PageRequest) {
      const guide = await guides.findPublicById(guideId);
      if (!guide) throw AppError.notFound('Guide not found');

      const page = await reviews.findPageByGuide(guideId, request);
      return {
        reviews: page.items,
        page: page.page,
        limit: page.pageSize,
        total: page.totalItems,
        totalPages: Math.ceil(page.totalItems / page.pageSize),
      };
    },

    /** Author-owned update. Hidden reviews are not editable through the public API. */
    async update(id: number, userId: number, input: UpdateGuideReviewInput): Promise<GuideReviewPublic> {
      const existing = await reviews.findById(id);
      if (!existing || existing.memberId !== userId) throw AppError.notFound('Review not found');
      if (existing.status !== 'published') throw AppError.notFound('Review not found');

      const updated = await reviews.updateForMember(id, userId, input);
      if (!updated) throw AppError.conflict('This review can no longer be updated');
      return requirePublic(id);
    },

    /** Author-owned delete. */
    async remove(id: number, userId: number): Promise<void> {
      const existing = await reviews.findById(id);
      if (!existing || existing.memberId !== userId) throw AppError.notFound('Review not found');
      const deleted = await reviews.deleteForMember(id, userId);
      if (!deleted) throw AppError.conflict('This review can no longer be deleted');
    },
  };
}

export type GuideReviewService = ReturnType<typeof createGuideReviewService>;

export const guideReviewService = createGuideReviewService({
  reviews: guideReviewRepository,
  bookings: guideBookingRepository,
  guides: guideProfileRepository,
});
