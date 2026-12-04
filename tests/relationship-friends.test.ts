import { afterEach, describe, expect, it, vi } from 'vitest';
import { databaseClient } from '../src/database/client.js';
import { relationshipRepository } from '../src/repositories/relationship.repository.js';
import { createRelationshipService } from '../src/services/relationship.service.js';
import { createFakeStore } from './helpers/chat-fakes.js';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('relationship gate includes friendships', () => {
  it('areConnected checks connections AND friendships', async () => {
    const query = vi.spyOn(databaseClient, 'query').mockResolvedValueOnce([{ ok: 1 }] as never);
    await expect(relationshipRepository.areConnected(9, 4)).resolves.toBe(true);
    const [sql, params] = query.mock.calls[0]!;
    expect(sql).toContain('connections');
    expect(sql).toContain('friendships');
    expect(params).toEqual([9, 4, 4, 9, 4, 9]);
  });

  it('connectedUserIds merges guide connections and friends', async () => {
    const query = vi
      .spyOn(databaseClient, 'query')
      .mockResolvedValueOnce([{ other_id: 5 }, { other_id: '7' }] as never);
    await expect(relationshipRepository.connectedUserIds(3)).resolves.toEqual([5, 7]);
    expect(query.mock.calls[0]![0]).toContain('friendships');
  });

  it('block removes friendship and pending requests in the same transaction', async () => {
    const statements: string[] = [];
    vi.spyOn(databaseClient, 'transaction').mockImplementation(async (work) =>
      work({
        id: 'tx',
        connection: {
          query: async (sql: string) => {
            statements.push(sql);
            return [{ affectedRows: 1 }];
          },
        },
      } as never),
    );
    await relationshipRepository.block(3, 8);
    expect(statements.some((s) => s.includes('user_blocks'))).toBe(true);
    expect(statements.some((s) => s.includes('DELETE FROM friendships'))).toBe(true);
    expect(statements.some((s) => s.includes('friend_requests'))).toBe(true);
  });

  it('denial message mentions friends', async () => {
    const store = createFakeStore(
      [
        { id: 1, firstName: 'A', lastName: 'A' },
        { id: 2, firstName: 'B', lastName: 'B' },
      ],
      [],
    );
    const service = createRelationshipService({ relationships: store.relationships });
    await expect(service.assertCanInteract(1, 2)).rejects.toMatchObject({
      statusCode: 403,
      code: 'CHAT_NOT_ALLOWED',
      message: expect.stringContaining('friends'),
    });
  });
});
