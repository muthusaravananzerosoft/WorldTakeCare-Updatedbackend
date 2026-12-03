import { describe, expect, it, vi } from 'vitest';
import type { GuideBookingRecord } from '../src/entities/guide-booking.types.js';
import type { GuidePublicDetail } from '../src/entities/guide-profile.types.js';
import type {
  GuideReviewPublic,
  GuideReviewRecord,
} from '../src/entities/guide-review.types.js';
import type { GuideReviewRepository } from '../src/repositories/guide-review.repository.js';
import {
  createGuideReviewService,
  type GuideReviewServiceDeps,
} from '../src/services/guide-review.service.js';
import {
  createGuideReviewBodySchema,
  updateGuideReviewBodySchema,
} from '../src/validators/guide-review.validation.js';

const member = { id: 12, role: 'member' as const };
const guideUser = { id: 25, role: 'guide' as const };
const now = () => new Date('2027-01-12T12:00:00.000Z');

function bookingRecord(overrides: Partial<GuideBookingRecord> = {}): GuideBookingRecord {
  return {
    id: 44,
    memberId: 12,
    guideId: 25,
    startDate: '2027-01-10',
    endDate: '2027-01-12',
    travelers: 2,
    meetingPoint: null,
    message: null,
    status: 'accepted',
    requestedAt: '2026-12-03T10:00:00.000Z',
    respondedAt: '2026-12-03T11:00:00.000Z',
    createdAt: '2026-12-03T10:00:00.000Z',
    updatedAt: '2026-12-03T11:00:00.000Z',
    ...overrides,
  };
}

function reviewRecord(overrides: Partial<GuideReviewRecord> = {}): GuideReviewRecord {
  return {
    id: 7,
    bookingId: 44,
    memberId: 12,
    guideId: 25,
    rating: 5,
    comment: 'Excellent local tour.',
    status: 'published',
    createdAt: '2027-01-12T12:00:00.000Z',
    updatedAt: '2027-01-12T12:00:00.000Z',
    ...overrides,
  };
}

function publicReview(overrides: Partial<GuideReviewPublic> = {}): GuideReviewPublic {
  return {
    id: 7,
    guideId: 25,
    rating: 5,
    comment: 'Excellent local tour.',
    member: { id: 12, firstName: 'Mem', lastName: 'Ber' },
    createdAt: '2027-01-12T12:00:00.000Z',
    updatedAt: '2027-01-12T12:00:00.000Z',
    ...overrides,
  };
}

function publicGuide(): GuidePublicDetail {
  return {
    id: 25,
    firstName: 'Gui',
    lastName: 'De',
    headline: 'Local expert',
    baseCity: 'Ubud',
    countryCode: 'ID',
    countryName: 'Indonesia',
    languages: ['English'],
    yearsOfExperience: 5,
    specialties: ['Culture'],
    hourlyRate: null,
    maxGroupSize: 8,
    profileImage: null,
    coverImage: null,
    verificationStatus: 'verified',
    rating: 5,
    reviewCount: 1,
    isFavorite: false,
    bio: null,
    guidingAreas: null,
    certificationTitle: null,
    tourPreferences: null,
  };
}

function makeDeps(): GuideReviewServiceDeps {
  const reviews: GuideReviewRepository = {
    create: vi.fn(async () => reviewRecord()),
    findById: vi.fn(async () => reviewRecord()),
    findPublicById: vi.fn(async () => publicReview()),
    findByBookingId: vi.fn(async () => null),
    findByMemberGuide: vi.fn(async () => null),
    updateForMember: vi.fn(async (_id, _memberId, patch) => reviewRecord({
      rating: patch.rating ?? 5,
      comment: patch.comment === undefined ? 'Excellent local tour.' : patch.comment,
    })),
    deleteForMember: vi.fn(async () => true),
    findPageByGuide: vi.fn(async (_guideId, request) => ({
      items: [publicReview()],
      page: request.page,
      pageSize: request.pageSize,
      totalItems: 1,
    })),
  };

  return {
    reviews,
    bookings: { findById: vi.fn(async () => bookingRecord()) },
    guides: { findPublicById: vi.fn(async () => publicGuide()) },
    now,
  };
}

const input = { bookingId: 44, rating: 5, comment: 'Excellent local tour.' };

describe('guideReviewService.create', () => {
  it('derives member and guide ids from the qualifying accepted booking', async () => {
    const deps = makeDeps();
    const svc = createGuideReviewService(deps);

    const res = await svc.create(member, input);

    expect(deps.reviews.create).toHaveBeenCalledWith({
      bookingId: 44,
      memberId: 12,
      guideId: 25,
      rating: 5,
      comment: 'Excellent local tour.',
    });
    expect(res.member.id).toBe(12);
    expect(res.guideId).toBe(25);
  });

  it('allows a review when the booking end date has arrived', async () => {
    const svc = createGuideReviewService(makeDeps());
    await expect(svc.create(member, input)).resolves.toMatchObject({ id: 7 });
  });

  it('rejects guide users', async () => {
    const svc = createGuideReviewService(makeDeps());
    await expect(svc.create(guideUser, input)).rejects.toMatchObject({ statusCode: 403 });
  });

  it('hides another member\'s booking', async () => {
    const deps = makeDeps();
    vi.mocked(deps.bookings.findById).mockResolvedValue(bookingRecord({ memberId: 99 }));
    const svc = createGuideReviewService(deps);

    await expect(svc.create(member, input)).rejects.toMatchObject({ statusCode: 404 });
    expect(deps.reviews.create).not.toHaveBeenCalled();
  });

  it.each(['pending', 'declined', 'cancelled'] as const)('rejects a %s booking', async (status) => {
    const deps = makeDeps();
    vi.mocked(deps.bookings.findById).mockResolvedValue(bookingRecord({ status }));
    const svc = createGuideReviewService(deps);

    await expect(svc.create(member, input)).rejects.toMatchObject({ statusCode: 409 });
  });

  it('rejects a booking whose end date is still in the future', async () => {
    const deps = makeDeps();
    vi.mocked(deps.bookings.findById).mockResolvedValue(bookingRecord({ endDate: '2027-01-13' }));
    const svc = createGuideReviewService(deps);

    await expect(svc.create(member, input)).rejects.toMatchObject({ statusCode: 409 });
  });

  it('rejects a second review for the same member/guide pair', async () => {
    const deps = makeDeps();
    vi.mocked(deps.reviews.findByMemberGuide).mockResolvedValue(reviewRecord());
    const svc = createGuideReviewService(deps);

    await expect(svc.create(member, input)).rejects.toMatchObject({ statusCode: 409 });
    expect(deps.reviews.create).not.toHaveBeenCalled();
  });

  it('rejects a duplicate review for the same booking', async () => {
    const deps = makeDeps();
    vi.mocked(deps.reviews.findByBookingId).mockResolvedValue(reviewRecord());
    const svc = createGuideReviewService(deps);

    await expect(svc.create(member, input)).rejects.toMatchObject({ statusCode: 409 });
  });

  it('turns a concurrent unique-key insert into a conflict', async () => {
    const deps = makeDeps();
    vi.mocked(deps.reviews.create).mockResolvedValue(null);
    const svc = createGuideReviewService(deps);

    await expect(svc.create(member, input)).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe('guideReviewService.listByGuide', () => {
  it('returns published reviews for a published guide', async () => {
    const deps = makeDeps();
    const svc = createGuideReviewService(deps);

    const res = await svc.listByGuide(25, { page: 2, pageSize: 10 });

    expect(deps.reviews.findPageByGuide).toHaveBeenCalledWith(25, { page: 2, pageSize: 10 });
    expect(res).toMatchObject({ total: 1, totalPages: 1, page: 2, limit: 10 });
    expect(res.reviews[0]?.member.firstName).toBe('Mem');
  });

  it('returns not found for a missing or unpublished guide', async () => {
    const deps = makeDeps();
    vi.mocked(deps.guides.findPublicById).mockResolvedValue(null);
    const svc = createGuideReviewService(deps);

    await expect(svc.listByGuide(25, { page: 1, pageSize: 10 })).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('guideReviewService.update', () => {
  it('lets the author update rating and clear the comment', async () => {
    const deps = makeDeps();
    const svc = createGuideReviewService(deps);

    await svc.update(7, 12, { rating: 4, comment: null });

    expect(deps.reviews.updateForMember).toHaveBeenCalledWith(7, 12, { rating: 4, comment: null });
  });

  it('hides the review from non-authors', async () => {
    const deps = makeDeps();
    const svc = createGuideReviewService(deps);

    await expect(svc.update(7, 99, { rating: 4 })).rejects.toMatchObject({ statusCode: 404 });
    expect(deps.reviews.updateForMember).not.toHaveBeenCalled();
  });

  it('does not expose hidden reviews through author update', async () => {
    const deps = makeDeps();
    vi.mocked(deps.reviews.findById).mockResolvedValue(reviewRecord({ status: 'hidden' }));
    const svc = createGuideReviewService(deps);

    await expect(svc.update(7, 12, { rating: 4 })).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('guideReviewService.remove', () => {
  it('lets the author delete the review', async () => {
    const deps = makeDeps();
    const svc = createGuideReviewService(deps);

    await svc.remove(7, 12);

    expect(deps.reviews.deleteForMember).toHaveBeenCalledWith(7, 12);
  });

  it('hides the review from non-authors', async () => {
    const deps = makeDeps();
    const svc = createGuideReviewService(deps);

    await expect(svc.remove(7, 25)).rejects.toMatchObject({ statusCode: 404 });
    expect(deps.reviews.deleteForMember).not.toHaveBeenCalled();
  });
});

describe('guide review validators', () => {
  it('rejects ratings outside 1-5', () => {
    expect(createGuideReviewBodySchema.safeParse({ ...input, rating: 0 }).success).toBe(false);
    expect(createGuideReviewBodySchema.safeParse({ ...input, rating: 6 }).success).toBe(false);
  });

  it('requires at least one update field and allows clearing the comment', () => {
    expect(updateGuideReviewBodySchema.safeParse({}).success).toBe(false);
    expect(updateGuideReviewBodySchema.safeParse({ comment: null }).success).toBe(true);
  });
});
