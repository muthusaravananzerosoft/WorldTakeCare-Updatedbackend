import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { USER_ROLES } from '../src/common/constants/auth.constants.js';
import { configureTokenVerifier } from '../src/middleware/auth.middleware.js';

const serviceMocks = vi.hoisted(() => ({
  create: vi.fn(),
  listByGuide: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
}));

vi.mock('../src/services/guide-review.service.js', () => ({
  guideReviewService: serviceMocks,
}));

import { createApp } from '../src/app.js';

const app = createApp();

configureTokenVerifier((token) => {
  if (token === 'member-token') return { id: 12, role: USER_ROLES.MEMBER };
  if (token === 'guide-token') return { id: 25, role: USER_ROLES.GUIDE };
  throw new Error('bad token');
});

const review = {
  id: 7,
  guideId: 25,
  rating: 5,
  comment: 'Excellent local tour.',
  member: { id: 12, firstName: 'Mem', lastName: 'Ber' },
  createdAt: '2027-01-12T12:00:00.000Z',
  updatedAt: '2027-01-12T12:00:00.000Z',
};

beforeEach(() => {
  vi.clearAllMocks();
  serviceMocks.create.mockResolvedValue(review);
  serviceMocks.listByGuide.mockResolvedValue({
    reviews: [review],
    page: 1,
    limit: 10,
    total: 1,
    totalPages: 1,
  });
  serviceMocks.update.mockResolvedValue({ ...review, rating: 4 });
  serviceMocks.remove.mockResolvedValue(undefined);
});

describe('GET /api/v1/guide-reviews', () => {
  it('is public and returns a paginated review list', async () => {
    const res = await request(app).get('/api/v1/guide-reviews?guideId=25&page=1&limit=10');

    expect(res.status).toBe(200);
    expect(res.body.data.reviews[0].member.firstName).toBe('Mem');
    expect(serviceMocks.listByGuide).toHaveBeenCalledWith(25, { page: 1, pageSize: 10 });
  });

  it('requires a positive integer guideId', async () => {
    const res = await request(app).get('/api/v1/guide-reviews');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(serviceMocks.listByGuide).not.toHaveBeenCalled();
  });
});

describe('POST /api/v1/guide-reviews', () => {
  it('requires authentication', async () => {
    const res = await request(app)
      .post('/api/v1/guide-reviews')
      .send({ bookingId: 44, rating: 5 });

    expect(res.status).toBe(401);
    expect(serviceMocks.create).not.toHaveBeenCalled();
  });

  it('creates a review for the authenticated user', async () => {
    const res = await request(app)
      .post('/api/v1/guide-reviews')
      .set('Authorization', 'Bearer member-token')
      .send({ bookingId: 44, rating: 5, comment: 'Excellent local tour.' });

    expect(res.status).toBe(201);
    expect(res.body.data.id).toBe(7);
    expect(serviceMocks.create).toHaveBeenCalledWith(
      { id: 12, role: 'member' },
      { bookingId: 44, rating: 5, comment: 'Excellent local tour.' },
    );
  });

  it('rejects invalid ratings before reaching the service', async () => {
    const res = await request(app)
      .post('/api/v1/guide-reviews')
      .set('Authorization', 'Bearer member-token')
      .send({ bookingId: 44, rating: 6 });

    expect(res.status).toBe(400);
    expect(serviceMocks.create).not.toHaveBeenCalled();
  });
});

describe('PATCH /api/v1/guide-reviews/:id', () => {
  it('updates a review through the authenticated author context', async () => {
    const res = await request(app)
      .patch('/api/v1/guide-reviews/7')
      .set('Authorization', 'Bearer member-token')
      .send({ rating: 4, comment: null });

    expect(res.status).toBe(200);
    expect(res.body.data.rating).toBe(4);
    expect(serviceMocks.update).toHaveBeenCalledWith(7, 12, { rating: 4, comment: null });
  });

  it('rejects an empty update body', async () => {
    const res = await request(app)
      .patch('/api/v1/guide-reviews/7')
      .set('Authorization', 'Bearer member-token')
      .send({});

    expect(res.status).toBe(400);
    expect(serviceMocks.update).not.toHaveBeenCalled();
  });
});

describe('DELETE /api/v1/guide-reviews/:id', () => {
  it('deletes through the authenticated author context', async () => {
    const res = await request(app)
      .delete('/api/v1/guide-reviews/7')
      .set('Authorization', 'Bearer member-token');

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ deleted: true });
    expect(serviceMocks.remove).toHaveBeenCalledWith(7, 12);
  });
});
