import { describe, expect, it } from 'vitest';
import {
  dedupeItems,
  interestConcepts,
  normalizeInterest,
  scoreMember,
  type InterestItem,
} from '../src/services/interest-matcher.js';

const i = (text: string): InterestItem => ({ text, fromTraits: false });
const t = (text: string): InterestItem => ({ text, fromTraits: true });

const viewer: InterestItem[] = [
  i('I want to learn French'),
  i('I want to travel to new places'),
  i('I like hiking'),
  i('I want to learn full stack development'),
  i('I want to socialize with people and explore'),
];

describe('scoreMember — requirement scenarios', () => {
  it('ranks a French tutor above a plain French enthusiast for a learner', () => {
    const tutor = scoreMember(viewer, [i('I am a French tutor'), i('I teach French')]);
    const fellow = scoreMember(viewer, [i('I want to learn French too')]);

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
      i('I am a full stack developer'),
      i('I teach programming'),
      i('I can guide people who want to learn full stack development'),
    ]);
    const casual = scoreMember(viewer, [i('I am a full stack developer')]);

    expect(teacher!.priority).toBe('TEACHING_MATCH');
    expect(teacher!.matchScore).toBeGreaterThan(casual!.matchScore);
  });

  it('matches travel interests between two members', () => {
    const member = scoreMember(viewer, [i('I enjoy travelling and exploring new places')]);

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
    const member = scoreMember(viewer, [i('Weekend hiking is my thing')]);

    expect(member).not.toBeNull();
    expect(member!.matchedInterests).toContainEqual(
      expect.objectContaining({ userInterest: 'I like hiking', matchType: 'STRONG_MATCH' }),
    );
  });

  it('reflects multiple matching interests in count and score', () => {
    const member = scoreMember(viewer, [
      i('I like hiking'),
      i('I want to explore new places'),
      i('I enjoy travelling'),
    ]);

    expect(member).not.toBeNull();
    expect(member!.matchedInterestsCount).toBeGreaterThanOrEqual(2);
  });

  it('returns null for unrelated interests — member is excluded', () => {
    const member = scoreMember(viewer, [i('I enjoy cooking'), i('I like watching movies')]);

    expect(member).toBeNull();
  });

  it('matches legacy trait chips but never above STRONG_MATCH', () => {
    const viewerItems = [i('I need to go hiking')];
    const member = scoreMember(viewerItems, [t('Hiking')]);

    expect(member).not.toBeNull();
    expect(member!.matchedInterests[0]!.matchType).toBe('STRONG_MATCH');
  });

  it('never upgrades a trait pair to TEACHING_MATCH', () => {
    const member = scoreMember([t('non_smoker'), i('I want to learn French')], [
      t('French Tutor'),
      t('non_smoker'),
    ]);

    expect(member).not.toBeNull();
    expect(member!.priority).not.toBe('TEACHING_MATCH');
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

describe('dedupeItems', () => {
  it('drops case-insensitive duplicates and empties', () => {
    const items = dedupeItems([i('Hiking'), i(' hiking '), i('Travel'), t('travel')]);
    expect(items).toHaveLength(2);
    expect(items[0]!.fromTraits).toBe(false);
  });
});
