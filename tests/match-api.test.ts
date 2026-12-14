import request from 'supertest';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { databaseClient } from '../src/database/client.js';
import { configureTokenVerifier } from '../src/middleware/auth.middleware.js';

const app = createApp();
const auth = { Authorization: 'Bearer viewer-12' };

beforeAll(() => {
  configureTokenVerifier((token) => {
    if (token !== 'viewer-12') throw new Error('bad token');
    return { id: 12, role: 'member' };
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

const candidateRow = (overrides: Record<string, unknown> = {}) => ({
  use_id: 101,
  fname: 'Amrita',
  lname: 'Rao',
  profile_img: null,
  img: null,
  sex: 2,
  dob: 631152000,
  marital_status: 1,
  languages: null,
  other: null,
  looking_to_meet: null,
  country_id: null,
  country_code: null,
  country_name: null,
  state_id: null,
  state_name: null,
  city: null,
  ...overrides,
});

function mockDb({
  viewerInterests = [] as string[],
  viewerOther = null as string | null,
  candidates = [] as Record<string, unknown>[],
  memberInterests = [] as { user_id: number; interest: string }[],
}) {
  return vi.spyOn(databaseClient, 'query').mockImplementation((sql: string) => {
    if (sql.includes('user_blocks')) {
      return Promise.resolve(candidates) as never;
    }
    if (sql.includes('FROM user_interests') && sql.includes('IN (')) {
      return Promise.resolve(memberInterests) as never;
    }
    if (sql.includes('FROM user_interests')) {
      return Promise.resolve(viewerInterests.map((interest) => ({ interest }))) as never;
    }
    if (sql.includes('education_level')) {
      return Promise.resolve([{ other: viewerOther }]) as never;
    }
    return Promise.resolve([]) as never;
  });
}

describe('GET /api/v1/discovery/members/matches', () => {
  it('requires a Bearer token', async () => {
    const res = await request(app).get('/api/v1/discovery/members/matches');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('returns members ranked by interest match with pair detail', async () => {
    mockDb({
      viewerInterests: ['I want to learn French', 'I like hiking'],
      candidates: [candidateRow({ use_id: 101 }), candidateRow({ use_id: 102, fname: 'Bala', lname: 'K' })],
      memberInterests: [
        { user_id: 101, interest: 'I am a French tutor' },
        { user_id: 101, interest: 'I like hiking' },
        { user_id: 102, interest: 'I like hiking' },
      ],
    });

    const res = await request(app).get('/api/v1/discovery/members/matches').set(auth);

    expect(res.status).toBe(200);
    const { data } = res.body;
    expect(data.hasInterests).toBe(true);
    expect(data.total).toBe(2);
    // 101 has a teaching match + shared hiking → first.
    expect(data.members[0]).toMatchObject({
      id: 101,
      priority: 'TEACHING_MATCH',
      matchedInterestsCount: 2,
    });
    expect(data.members[0].matchedInterests).toContainEqual({
      userInterest: 'I want to learn French',
      memberInterest: 'I am a French tutor',
      matchType: 'TEACHING_MATCH',
    });
    expect(data.members[0].interests).toContain('I am a French tutor');
    expect(data.members[0].matchScore).toBeGreaterThan(data.members[1].matchScore);
    expect(data.members[1]).toMatchObject({ id: 102 });
  });

  it('excludes members with no matching interest', async () => {
    mockDb({
      viewerInterests: ['I want to learn French'],
      candidates: [candidateRow({ use_id: 101 })],
      memberInterests: [{ user_id: 101, interest: 'I enjoy cooking' }],
    });

    const res = await request(app).get('/api/v1/discovery/members/matches').set(auth);
    expect(res.status).toBe(200);
    expect(res.body.data.members).toHaveLength(0);
    expect(res.body.data.total).toBe(0);
  });

  it('returns an empty list with hasInterests=false when the viewer saved nothing', async () => {
    mockDb({ viewerInterests: [], viewerOther: null, candidates: [candidateRow()] });

    const res = await request(app).get('/api/v1/discovery/members/matches').set(auth);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ members: [], hasInterests: false, total: 0 });
  });

  it('does NOT match on trait chips — only free-text interests count', async () => {
    mockDb({
      viewerInterests: [],
      viewerOther: 'Hiking',
      candidates: [candidateRow({ use_id: 101, other: 'Hiking' })],
      memberInterests: [],
    });

    const res = await request(app).get('/api/v1/discovery/members/matches').set(auth);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ members: [], hasInterests: false, total: 0 });
  });
});

describe('GET /api/v1/discovery/members/matched-all', () => {
  it('requires a Bearer token', async () => {
    const res = await request(app).get('/api/v1/discovery/members/matched-all');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('lists ALL members — matches first, zero-percent members at the bottom', async () => {
    mockDb({
      viewerInterests: ['I want to learn French', 'I like hiking'],
      candidates: [
        candidateRow({ use_id: 101 }),
        candidateRow({ use_id: 102, fname: 'Bala', lname: 'K' }),
        candidateRow({ use_id: 103, fname: 'Divya', lname: 'S' }),
        candidateRow({ use_id: 104, fname: 'NoInterest', lname: 'Member' }),
      ],
      memberInterests: [
        { user_id: 101, interest: 'I am a French tutor' },
        { user_id: 101, interest: 'I like hiking' },
        { user_id: 102, interest: 'I like hiking' },
        { user_id: 103, interest: 'I enjoy cooking' },
        // 104 — no interest rows at all
      ],
    });

    const res = await request(app)
      .get('/api/v1/discovery/members/matched-all')
      .set(auth);

    expect(res.status).toBe(200);
    const { data } = res.body;
    expect(data.hasInterests).toBe(true);
    expect(data.total).toBe(4);
    const ids = data.members.map((m: { id: number }) => m.id);
    expect(ids).toEqual([101, 102, 103, 104]);

    expect(data.members[0]).toMatchObject({
      id: 101,
      matchPercentage: 70,
      matchedInterestsCount: 2,
      priority: 'TEACHING_MATCH',
    });
    expect(data.members[1]).toMatchObject({ id: 102, matchPercentage: 25 });
    expect(data.members[2]).toMatchObject({
      id: 103,
      matchPercentage: 0,
      matchedInterests: [],
      matchedInterestsCount: 0,
      priority: null,
    });
    expect(data.members[3]).toMatchObject({ id: 104, matchPercentage: 0, priority: null });
  });

  it('lists every member at 0% when the viewer has no interests', async () => {
    mockDb({
      viewerInterests: [],
      viewerOther: null,
      candidates: [candidateRow({ use_id: 101 }), candidateRow({ use_id: 102 })],
      memberInterests: [{ user_id: 101, interest: 'I am a French tutor' }],
    });

    const res = await request(app)
      .get('/api/v1/discovery/members/matched-all')
      .set(auth);
    expect(res.status).toBe(200);
    expect(res.body.data.hasInterests).toBe(false);
    expect(res.body.data.members).toHaveLength(2);
    expect(res.body.data.members.every((m: { matchPercentage: number }) => m.matchPercentage === 0)).toBe(
      true,
    );
  });

  it('q searches member interests — every keyword word must appear in their interests', async () => {
    const spy = mockDb({
      viewerInterests: ['x'],
      candidates: [candidateRow()],
      memberInterests: [{ user_id: 101, interest: 'I am a French tutor' }],
    });

    const res = await request(app)
      .get('/api/v1/discovery/members/matched-all?q=french%20tutor')
      .set(auth);

    expect(res.status).toBe(200);
    const candidatesCall = spy.mock.calls.find(([sql]) => String(sql).includes('user_blocks'));
    expect(candidatesCall).toBeDefined();
    const [sql, params] = candidatesCall as [string, unknown[]];
    // One EXISTS-per-keyword branch on user_interests alongside the name LIKEs.
    expect((String(sql).match(/FROM user_interests/g) ?? []).length).toBe(2);
    expect(params).toEqual(expect.arrayContaining(['%french%', '%tutor%']));
  });

  it('q still matches names — a word with no interest hit falls back to the name branches', async () => {
    const spy = mockDb({ viewerInterests: ['x'], candidates: [candidateRow()], memberInterests: [] });

    const res = await request(app).get('/api/v1/discovery/members/matched-all?q=amrita').set(auth);

    expect(res.status).toBe(200);
    const candidatesCall = spy.mock.calls.find(([sql]) => String(sql).includes('user_blocks'));
    const [sql, params] = candidatesCall as [string, unknown[]];
    expect(String(sql)).toContain('LOWER(CONCAT(u.fname');
    // "amrita" is also a candidate interest keyword — single EXISTS branch.
    expect(params).toEqual(expect.arrayContaining(['%amrita%']));
  });

  it('typing "tourist guide" also matches members carrying the tourist_guide trait badge', async () => {
    const spy = mockDb({ viewerInterests: ['x'], candidates: [candidateRow()], memberInterests: [] });

    const res = await request(app)
      .get('/api/v1/discovery/members/matched-all?q=tourist%20guide')
      .set(auth);

    expect(res.status).toBe(200);
    const candidatesCall = spy.mock.calls.find(([sql]) => String(sql).includes('user_blocks'));
    const [sql] = candidatesCall as [string, unknown[]];
    expect(String(sql)).toContain(`FIND_IN_SET('tourist_guide', u.other)`);
  });
});
