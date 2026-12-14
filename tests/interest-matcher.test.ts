import { describe, expect, it } from 'vitest';
import {
  dedupeInterests,
  interestConcepts,
  normalizeInterest,
  scoreMember,
} from '../src/services/interest-matcher.js';

const viewer: string[] = [
  'I want to learn French',
  'I want to travel to new places',
  'I like hiking',
  'I want to learn full stack development',
  'I want to socialize with people and explore',
];

describe('scoreMember — requirement scenarios', () => {
  it('ranks a French tutor above a plain French enthusiast for a learner', () => {
    const tutor = scoreMember(viewer, ['I am a French tutor', 'I teach French']);
    const fellow = scoreMember(viewer, ['I want to learn French too']);

    expect(tutor).not.toBeNull();
    expect(tutor!.priority).toBe('TEACHING_MATCH');
    expect(tutor!.matchedInterests).toContainEqual(
      expect.objectContaining({ matchType: 'TEACHING_MATCH' }),
    );
    expect(fellow).not.toBeNull();
    expect(fellow!.priority).not.toBe('TEACHING_MATCH');
    expect(tutor!.matchScore).toBeGreaterThan(fellow!.matchScore);
  });

  it('ranks a programming teacher above a member without teaching intent', () => {
    const teacher = scoreMember(viewer, [
      'I am a full stack developer',
      'I teach programming',
      'I can guide people who want to learn full stack development',
    ]);
    const casual = scoreMember(viewer, ['I am a full stack developer']);

    expect(teacher!.priority).toBe('TEACHING_MATCH');
    expect(teacher!.matchScore).toBeGreaterThan(casual!.matchScore);
  });

  it('matches travel interests between two members', () => {
    const member = scoreMember(viewer, ['I enjoy travelling and exploring new places']);

    expect(member).not.toBeNull();
    expect(
      member!.matchedInterests.some(
        (p) =>
          p.userInterest === 'I want to travel to new places' ||
          p.userInterest === 'I want to socialize with people and explore',
      ),
    ).toBe(true);
  });

  it('matches hiking interests between two members', () => {
    const member = scoreMember(viewer, ['Weekend hiking is my thing']);

    expect(member).not.toBeNull();
    expect(member!.matchedInterests).toContainEqual(
      expect.objectContaining({ userInterest: 'I like hiking', matchType: 'STRONG_MATCH' }),
    );
  });

  it('reflects multiple matching interests in count and score', () => {
    const member = scoreMember(viewer, [
      'I like hiking',
      'I want to explore new places',
      'I enjoy travelling',
    ]);

    expect(member).not.toBeNull();
    expect(member!.matchedInterestsCount).toBeGreaterThanOrEqual(2);
  });

  it('returns null for unrelated interests — member is excluded', () => {
    const member = scoreMember(viewer, ['I enjoy cooking', 'I like watching movies']);

    expect(member).toBeNull();
  });

  it('still produces TEACHING_MATCH only on real teach intent, not shared words', () => {
    const teacher = scoreMember(['I want to learn French'], ['I am a French tutor']);
    const sharer = scoreMember(['I want to learn French'], ['I love French']);

    expect(teacher!.priority).toBe('TEACHING_MATCH');
    expect(sharer!.priority).toBe('STRONG_MATCH');
  });
});

describe('normalizeInterest / interestConcepts', () => {
  it('normalizes case, punctuation and whitespace', () => {
    expect(normalizeInterest('  I want to Learn  FRENCH!! ')).toBe('i want to learn french');
  });

  it('strips filler and intent words, keeps subject concepts', () => {
    expect([...interestConcepts('I want to learn French')]).toEqual(['french']);
  });

  it('maps synonyms onto one concept', () => {
    const a = interestConcepts('I want to travel to new places');
    const b = interestConcepts('I enjoy travelling');
    expect([...a]).toEqual(['travel']);
    expect([...b]).toEqual(['travel']);
  });
});

describe('dedupeInterests', () => {
  it('drops case-insensitive duplicates and empties', () => {
    const items = dedupeInterests(['Hiking', ' hiking ', 'Travel', 'TRAVEL']);
    expect(items).toEqual(['Hiking', 'Travel']);
  });
});
