import { describe, expect, it, vi } from 'vitest';
import type {
  GuideBookingDetail,
  GuideBookingRecord,
} from '../src/entities/guide-booking.types.js';
import type { GuidePublicDetail } from '../src/entities/guide-profile.types.js';
import type { GuideBookingRepository } from '../src/repositories/guide-booking.repository.js';
import type { Page, PageRequest } from '../src/repositories/repository.interface.js';
import {
  createGuideBookingService,
  type GuideBookingServiceDeps,
} from '../src/services/guide-booking.service.js';
import { createGuideBookingBodySchema } from '../src/validators/guide-booking.validation.js';

const member = { id: 12, role: 'member' as const };
const guideUser = { id: 25, role: 'guide' as const };

function bookingRecord(overrides: Partial<GuideBookingRecord> = {}): GuideBookingRecord {
  return {
    id: 1,
    memberId: 12,
    guideId: 25,
    startDate: '2027-01-10',
    endDate: '2027-01-12',
    travelers: 2,
    meetingPoint: 'Ubud, Bali',
    message: 'We would like a culture and food tour.',
    status: 'pending',
    requestedAt: '2026-12-03T10:00:00.000Z',
    respondedAt: null,
    createdAt: '2026-12-03T10:00:00.000Z',
    updatedAt: '2026-12-03T10:00:00.000Z',
    ...overrides,
  };
}

function bookingDetail(overrides: Partial<GuideBookingDetail> = {}): GuideBookingDetail {
  return {
    ...bookingRecord(),
    member: { id: 12, firstName: 'Mem', lastName: 'Ber' },
    guide: { id: 25, firstName: 'Gui', lastName: 'De' },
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
    hourlyRate: { amount: 25, currency: 'USD' },
    maxGroupSize: 8,
    profileImage: null,
    coverImage: null,
    verificationStatus: 'verified',
    rating: null,
    reviewCount: 0,
    isFavorite: false,
    bio: null,
    guidingAreas: ['Ubud'],
    certificationTitle: null,
    tourPreferences: null,
  };
}

function makeDeps(): GuideBookingServiceDeps {
  const emptyPage = <T,>({ page, pageSize }: PageRequest): Page<T> => ({
    items: [],
    page,
    pageSize,
    totalItems: 0,
  });
  const bookings: GuideBookingRepository = {
    create: vi.fn(async () => bookingRecord()),
    findById: vi.fn(async () => bookingRecord()),
    findDetailById: vi.fn(async () => bookingDetail()),
    findActiveOverlap: vi.fn(async () => null),
    setStatusIfCurrent: vi.fn(async (_id, status) => bookingRecord({ status })),
    findPageByUser: vi.fn<GuideBookingRepository['findPageByUser']>(async (_u, _f, r) =>
      emptyPage<GuideBookingDetail>(r),
    ),
  };
  return {
    bookings,
    guides: { findPublicById: vi.fn(async () => publicGuide()) },
  };
}

const input = {
  guideId: 25,
  startDate: '2027-01-10',
  endDate: '2027-01-12',
  travelers: 2,
  meetingPoint: 'Ubud, Bali',
  message: 'We would like a culture and food tour.',
};

describe('guideBookingService.create', () => {
  it('stores a pending request addressed to the guide', async () => {
    const deps = makeDeps();
    const svc = createGuideBookingService(deps);

    const res = await svc.create(member, input);

    expect(deps.bookings.create).toHaveBeenCalledWith({
      memberId: 12,
      guideId: 25,
      startDate: '2027-01-10',
      endDate: '2027-01-12',
      travelers: 2,
      meetingPoint: 'Ubud, Bali',
      message: 'We would like a culture and food tour.',
    });
    expect(res.status).toBe('pending');
    expect(res.guide.id).toBe(25);
  });

  it('rejects when the sender is not a member', async () => {
    const svc = createGuideBookingService(makeDeps());

    await expect(svc.create(guideUser, input)).rejects.toMatchObject({ statusCode: 403 });
  });

  it('rejects when the guide is missing, inactive, suspended or unpublished', async () => {
    const deps = makeDeps();
    vi.mocked(deps.guides.findPublicById).mockResolvedValue(null);
    const svc = createGuideBookingService(deps);

    await expect(svc.create(member, input)).rejects.toMatchObject({ statusCode: 404 });
    expect(deps.bookings.create).not.toHaveBeenCalled();
  });

  it('rejects overlapping pending or accepted requests for the same member/guide pair', async () => {
    const deps = makeDeps();
    vi.mocked(deps.bookings.findActiveOverlap).mockResolvedValue(bookingRecord());
    const svc = createGuideBookingService(deps);

    await expect(svc.create(member, input)).rejects.toMatchObject({ statusCode: 409 });
    expect(deps.bookings.create).not.toHaveBeenCalled();
  });

  it('rejects a group larger than the guide maximum', async () => {
    const svc = createGuideBookingService(makeDeps());

    await expect(svc.create(member, { ...input, travelers: 9 })).rejects.toMatchObject({
      statusCode: 400,
    });
  });
});

describe('guideBookingService.respond', () => {
  it('lets the addressed guide accept a pending request', async () => {
    const deps = makeDeps();
    const svc = createGuideBookingService(deps);

    await svc.respond(1, 25, 'accept');

    expect(deps.bookings.setStatusIfCurrent).toHaveBeenCalledWith(1, 'accepted', ['pending']);
  });

  it('lets the addressed guide decline a pending request', async () => {
    const deps = makeDeps();
    const svc = createGuideBookingService(deps);

    await svc.respond(1, 25, 'decline');

    expect(deps.bookings.setStatusIfCurrent).toHaveBeenCalledWith(1, 'declined', ['pending']);
  });

  it('hides the booking from users other than the addressed guide', async () => {
    const deps = makeDeps();
    const svc = createGuideBookingService(deps);

    await expect(svc.respond(1, 12, 'accept')).rejects.toMatchObject({ statusCode: 404 });
    expect(deps.bookings.setStatusIfCurrent).not.toHaveBeenCalled();
  });

  it('rejects a response after the request is no longer pending', async () => {
    const deps = makeDeps();
    vi.mocked(deps.bookings.findById).mockResolvedValue(bookingRecord({ status: 'accepted' }));
    const svc = createGuideBookingService(deps);

    await expect(svc.respond(1, 25, 'accept')).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe('guideBookingService.cancel', () => {
  it('lets the requesting member cancel an accepted booking', async () => {
    const deps = makeDeps();
    vi.mocked(deps.bookings.findById).mockResolvedValue(bookingRecord({ status: 'accepted' }));
    const svc = createGuideBookingService(deps);

    await svc.cancel(1, 12);

    expect(deps.bookings.setStatusIfCurrent).toHaveBeenCalledWith(1, 'cancelled', [
      'pending',
      'accepted',
    ]);
  });

  it('does not let the guide cancel through the member cancellation action', async () => {
    const deps = makeDeps();
    const svc = createGuideBookingService(deps);

    await expect(svc.cancel(1, 25)).rejects.toMatchObject({ statusCode: 404 });
    expect(deps.bookings.setStatusIfCurrent).not.toHaveBeenCalled();
  });

  it('rejects cancellation of a declined booking', async () => {
    const deps = makeDeps();
    vi.mocked(deps.bookings.findById).mockResolvedValue(bookingRecord({ status: 'declined' }));
    const svc = createGuideBookingService(deps);

    await expect(svc.cancel(1, 12)).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe('guideBookingService.getById', () => {
  it('lets a party read the booking', async () => {
    const svc = createGuideBookingService(makeDeps());
    const res = await svc.getById(1, 25);
    expect(res.member.id).toBe(12);
  });

  it('hides the booking from unrelated users', async () => {
    const svc = createGuideBookingService(makeDeps());
    await expect(svc.getById(1, 99)).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('createGuideBookingBodySchema', () => {
  it('rejects an end date before the start date', () => {
    const result = createGuideBookingBodySchema.safeParse({
      ...input,
      startDate: '2027-01-12',
      endDate: '2027-01-10',
    });
    expect(result.success).toBe(false);
  });

  it('rejects impossible calendar dates', () => {
    const result = createGuideBookingBodySchema.safeParse({ ...input, startDate: '2027-02-30' });
    expect(result.success).toBe(false);
  });
});
