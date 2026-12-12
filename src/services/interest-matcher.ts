/**
 * Interest matching engine — pure, testable scoring with no I/O.
 *
 * Free-text interests ("I want to learn French") and legacy trait labels are
 * normalised into concept tokens, then every viewer interest is compared
 * against every member interest:
 *
 *   TEACHING_MATCH — the viewer wants to LEARN a subject and the member
 *                    expresses TEACH intent on it (learn French ↔ French tutor).
 *                    Only free-text pairs qualify — trait chips carry no intent.
 *   STRONG_MATCH   — the pair shares most of its concept tokens.
 *   GENERAL_MATCH  — the pair shares at least one concept token.
 *
 * A member's score is the sum of its best pair per viewer interest, capped
 * at 100; priority is the highest pair type achieved.
 */

export type MatchType = 'TEACHING_MATCH' | 'STRONG_MATCH' | 'GENERAL_MATCH';

export interface InterestItem {
  text: string;
  /** Trait chips carry no teach/learn intent — capped at GENERAL/STRONG. */
  fromTraits: boolean;
}

export interface MatchedInterestPair {
  userInterest: string;
  memberInterest: string;
  matchType: MatchType;
  score: number;
}

export interface MatchResult {
  matchedInterests: MatchedInterestPair[];
  matchedInterestsCount: number;
  matchScore: number;
  priority: MatchType;
}

const PAIR_SCORES: Record<MatchType, number> = {
  TEACHING_MATCH: 45,
  STRONG_MATCH: 25,
  GENERAL_MATCH: 12,
};

const TYPE_RANK: Record<MatchType, number> = {
  TEACHING_MATCH: 3,
  STRONG_MATCH: 2,
  GENERAL_MATCH: 1,
};

const LEARN_WORDS = new Set([
  'learn', 'learning', 'learnt', 'study', 'studying', 'practice', 'practise',
  'practicing', 'practising', 'master', 'mastering', 'beginner', 'pick', 'improve',
]);

const TEACH_WORDS = new Set([
  'teach', 'teaching', 'teaches', 'tutor', 'tutoring', 'tutoriel', 'train',
  'training', 'trainer', 'guide', 'guiding', 'coach', 'coaching', 'mentor',
  'mentoring', 'instructor', 'teacher', 'lesson', 'lessons', 'classes',
]);

/** Filler words that carry no subject meaning. */
const STOPWORDS = new Set([
  'i', 'me', 'my', 'we', 'our', 'you', 'your', 'he', 'she', 'they', 'them',
  'a', 'an', 'the', 'and', 'or', 'of', 'in', 'on', 'at', 'to', 'for', 'with',
  'by', 'as', 'is', 'am', 'are', 'was', 'be', 'been', 'do', 'does', 'did',
  'will', 'would', 'can', 'could', 'should', 'it', 'its', 'this', 'that',
  'want', 'wanna', 'need', 'needs', 'like', 'likes', 'love', 'loves', 'enjoy',
  'enjoys', 'enjoying', 'going', 'go', 'goes', 'get', 'getting', 'make',
  'have', 'has', 'had', 'who', 'whom', 'some', 'someone', 'something',
  'people', 'person', 'really', 'very', 'more', 'most', 'also', 'just',
  'new', 'old', 'good', 'best', 'am', 'im', 'ive', 'into', 'out', 'up',
  'around', 'about', 'over', 'places', 'things', 'something', 'anything',
  'want to', 'looking', 'looking for', 'keen', 'interested', 'interest',
  'meet', 'meeting', 'help', 'helping', 'others',
]);

/**
 * Concept groups — related words collapse onto one token so "travelling",
 * "exploring" and "trip" all match `travel`. Anything unlisted matches
 * literally (after light stemming).
 */
const SYNONYM_GROUPS: string[][] = [
  ['travel', 'travelling', 'traveling', 'traveller', 'traveler', 'trip', 'trips',
    'journey', 'journeys', 'tour', 'tours', 'touring', 'explore', 'exploring',
    'exploration', 'backpacking', 'wanderlust', 'vacation', 'vacations'],
  ['hike', 'hiking', 'hiker', 'trek', 'trekking', 'trekker', 'trail', 'trails',
    'climb', 'climbing', 'climber', 'mountaineering', 'mountain'],
  ['photo', 'photos', 'photography', 'photographer', 'photographers', 'photographic'],
  ['code', 'coding', 'coder', 'program', 'programs', 'programming', 'programmer',
    'programmers', 'develop', 'developer', 'developers', 'development', 'dev',
    'software', 'fullstack', 'stack', 'webdev', 'engineer', 'engineering'],
  ['cook', 'cooking', 'cooks', 'culinary', 'cuisine', 'chef', 'baking', 'bake', 'baker'],
  ['music', 'musician', 'musicians', 'singing', 'singer', 'singers', 'song', 'songs',
    'guitar', 'piano', 'melody'],
  ['film', 'films', 'movie', 'movies', 'cinema', 'netflix', 'series'],
  ['read', 'reading', 'reader', 'readers', 'book', 'books', 'novel', 'novels',
    'literature', 'writing', 'writer', 'poetry', 'poem', 'poems'],
  ['game', 'games', 'gaming', 'gamer', 'gamers', 'videogame', 'esports', 'chess'],
  ['fitness', 'fit', 'gym', 'workout', 'workouts', 'exercise', 'exercising',
    'running', 'runner', 'jogging', 'jogger', 'yoga'],
  ['socialize', 'socialise', 'socializing', 'socialising', 'friends', 'friendship',
    'friendships', 'social'],
  ['art', 'arts', 'artist', 'artists', 'painting', 'paint', 'painter', 'drawing',
    'draw', 'sketch', 'sketching', 'sketcher'],
  ['dance', 'dancing', 'dancer', 'dancers', 'salsa', 'ballet', 'choreography'],
  ['food', 'foods', 'foodie', 'foodies', 'restaurant', 'restaurants', 'dining'],
  ['sport', 'sports', 'football', 'soccer', 'cricket', 'basketball', 'tennis',
    'badminton', 'volleyball', 'hockey'],
  ['swim', 'swimming', 'swimmer', 'beach', 'beaches', 'surfing', 'surf', 'surfer'],
  ['pet', 'pets', 'dog', 'dogs', 'cat', 'cats', 'puppy', 'kitten'],
  ['adventure', 'adventures', 'adventurous', 'adventurer', 'adventurers'],
  ['language', 'languages', 'linguistics', 'bilingual', 'multilingual'],
  ['culture', 'cultures', 'cultural', 'heritage', 'history', 'historical'],
  ['nature', 'wildlife', 'outdoors', 'camping', 'camper', 'camp'],
  ['tech', 'technology', 'gadgets', 'ai', 'ml'],
  ['meditation', 'mindfulness', 'spiritual', 'spirituality'],
];

const CONCEPT_OF = new Map<string, string>();
for (const group of SYNONYM_GROUPS) {
  const concept = group[0]!;
  for (const word of group) CONCEPT_OF.set(word, concept);
}

export function normalizeInterest(text: string): string {
  return text
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Conservative stemming — plural 's'/'es' and 'ing'/'ed' endings only. */
function stem(word: string): string {
  if (CONCEPT_OF.has(word)) return word;
  if (word.length > 5 && word.endsWith('ing')) return word.slice(0, -3);
  if (word.length > 4 && word.endsWith('ied')) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && word.endsWith('ed')) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('es')) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

function wordsOf(text: string): string[] {
  const normalized = normalizeInterest(text);
  return normalized ? normalized.split(' ') : [];
}

/** Subject concepts — stopwords and teach/learn intent words removed. */
export function interestConcepts(text: string): Set<string> {
  const concepts = new Set<string>();
  for (const raw of wordsOf(text)) {
    if (STOPWORDS.has(raw) || LEARN_WORDS.has(raw) || TEACH_WORDS.has(raw)) continue;
    const stemmed = stem(raw);
    concepts.add(CONCEPT_OF.get(raw) ?? CONCEPT_OF.get(stemmed) ?? stemmed);
  }
  return concepts;
}

function intentOf(text: string): { learn: boolean; teach: boolean } {
  const words = wordsOf(text);
  return {
    learn: words.some((w) => LEARN_WORDS.has(w)),
    teach: words.some((w) => TEACH_WORDS.has(w)),
  };
}

interface ParsedItem {
  item: InterestItem;
  concepts: Set<string>;
  learn: boolean;
  teach: boolean;
}

function parse(item: InterestItem): ParsedItem {
  const intent = item.fromTraits ? { learn: false, teach: false } : intentOf(item.text);
  return { item, concepts: interestConcepts(item.text), ...intent };
}

function pairType(viewer: ParsedItem, member: ParsedItem, shared: number, minSize: number): MatchType {
  if (viewer.learn && member.teach) return 'TEACHING_MATCH';
  if (shared >= 2 || (minSize > 0 && shared / minSize >= 0.5)) return 'STRONG_MATCH';
  return 'GENERAL_MATCH';
}

/**
 * Score one member against the viewer. Returns null when nothing matches.
 * Each viewer interest contributes its single best pair so the count is the
 * number of viewer interests covered and repeated chips can't inflate it.
 */
export function scoreMember(viewerItems: InterestItem[], memberItems: InterestItem[]): MatchResult | null {
  const viewers = viewerItems.map(parse);
  const members = memberItems.map(parse);
  const best = new Map<string, MatchedInterestPair>();

  for (const v of viewers) {
    for (const m of members) {
      let shared = 0;
      for (const c of v.concepts) if (m.concepts.has(c)) shared += 1;
      if (shared === 0) continue;
      const minSize = Math.min(v.concepts.size, m.concepts.size);
      const type = pairType(v, m, shared, minSize);
      const score = PAIR_SCORES[type];
      const existing = best.get(v.item.text);
      if (!existing || score > existing.score) {
        best.set(v.item.text, {
          userInterest: v.item.text,
          memberInterest: m.item.text,
          matchType: type,
          score,
        });
      }
    }
  }

  const pairs = [...best.values()].sort(
    (a, b) => TYPE_RANK[b.matchType] - TYPE_RANK[a.matchType] || b.score - a.score,
  );
  if (pairs.length === 0) return null;

  const matchScore = Math.min(100, pairs.reduce((sum, p) => sum + p.score, 0));
  const priority = pairs[0]!.matchType;
  return {
    matchedInterests: pairs,
    matchedInterestsCount: pairs.length,
    matchScore,
    priority,
  };
}

/** Dedupe viewer/member item lists by normalized text, interests winning over traits. */
export function dedupeItems(items: InterestItem[]): InterestItem[] {
  const seen = new Set<string>();
  const out: InterestItem[] = [];
  for (const item of items) {
    const key = normalizeInterest(item.text);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}
