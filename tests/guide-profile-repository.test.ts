import { afterEach, describe, expect, it, vi } from 'vitest';
import { databaseClient } from '../src/database/client.js';
import { guideProfileRepository } from '../src/repositories/guide-profile.repository.js';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('guide directory repository', () => {
  it('q searches name, location and guide profile text (headline, specialties, areas, languages)', async () => {
    const query = vi
      .spyOn(databaseClient, 'query')
      .mockResolvedValueOnce([{ total: 1 }] as never)
      .mockResolvedValueOnce([] as never);

    const result = await guideProfileRepository.findPublicPage(
      { q: 'tourist guide', sort: 'recommended' },
      { page: 1, pageSize: 12 },
    );

    expect(result.totalItems).toBe(1);
    const [countSql, countParams] = query.mock.calls[0]!;
    expect(countSql).toContain('p.profile_status = \'published\'');
    expect(countSql).toContain('u.fname LIKE ?');
    expect(countSql).toContain('p.base_city LIKE ?');
    expect(countSql).toContain('co.name LIKE ?');
    expect(countSql).toContain('p.headline LIKE ?');
    expect(countSql).toContain('LOWER(CAST(p.specialties AS CHAR))');
    expect(countSql).toContain('LOWER(CAST(p.guiding_areas AS CHAR))');
    expect(countSql).toContain('LOWER(CAST(p.languages AS CHAR))');
    expect(countParams).toEqual([
      '%tourist guide%', '%tourist guide%', '%tourist guide%', '%tourist guide%',
      '%tourist guide%', '%tourist guide%', '%tourist guide%', '%tourist guide%',
    ]);
  });
});
