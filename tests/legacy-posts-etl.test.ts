import { describe, expect, it } from 'vitest';
import {
  buildLegacyPostPlan,
  cleanLegacyText,
  legacyPicturePath,
  parseLegacyDateParts,
  resolveLegacyCommentDate,
  resolveLegacyDate,
} from '../src/scripts/legacy-posts-etl.js';

const NOW = new Date(2026, 11, 3, 12, 0, 0); // 3 Dec 2026, local time

describe('legacy posts ETL', () => {
  it('parses "Month dd hh:mm:ss am" dates', () => {
    expect(parseLegacyDateParts('November 21 10:15:33 am')).toEqual({
      month: 10,
      day: 21,
      hour: 10,
      minute: 15,
      second: 33,
    });
    expect(parseLegacyDateParts('Jan 05 12:01 pm')).toMatchObject({ month: 0, day: 5, hour: 12 });
    expect(parseLegacyDateParts('Jan 05 12:01 am')).toMatchObject({ hour: 0 });
    expect(parseLegacyDateParts('Mar 3 07:00:00 PM')).toMatchObject({ hour: 19 });
    expect(parseLegacyDateParts('garbage')).toBeNull();
    expect(parseLegacyDateParts('')).toBeNull();
    expect(parseLegacyDateParts(null)).toBeNull();
  });

  it('year rule: this year unless that is in the future, then last year', () => {
    expect(resolveLegacyDate('November 21 10:00:00 am', NOW)?.getFullYear()).toBe(2026);
    expect(resolveLegacyDate('December 25 10:00:00 am', NOW)?.getFullYear()).toBe(2025);
    expect(resolveLegacyDate('February 29 10:00:00 am', NOW)?.getFullYear()).toBe(2024);
  });

  it('a comment is never dated before its post nor in the future', () => {
    const post = new Date(2025, 11, 30, 9, 0, 0);
    expect(resolveLegacyCommentDate('December 31 10:00:00 am', post, NOW)?.getFullYear()).toBe(
      2025,
    );
    expect(resolveLegacyCommentDate('January 02 10:00:00 am', post, NOW)?.getFullYear()).toBe(2026);
    const recent = new Date(2026, 11, 2, 9, 0, 0);
    expect(resolveLegacyCommentDate('December 01 10:00:00 am', recent, NOW)).toEqual(recent);
  });

  it('strips tags and decodes entities', () => {
    expect(cleanLegacyText('<script>alert(1)</script>Hi &amp; <b>bye</b>&#39;')).toBe(
      "alert(1)Hi & bye'",
    );
    expect(cleanLegacyText('&lt;img src=x onerror=1&gt;ok')).toBe('ok');
    expect(cleanLegacyText('  ')).toBe('');
  });

  it('keeps only relative image paths', () => {
    expect(legacyPicturePath('users/12/1600_x.JPG')).toBe('users/12/1600_x.JPG');
    expect(legacyPicturePath(' ')).toBeNull();
    expect(legacyPicturePath('users/12/shell.php')).toBeNull();
    expect(legacyPicturePath('../etc/passwd.png')).toBeNull();
    expect(legacyPicturePath('http://evil/x.png')).toBeNull();
  });

  it('plans posts and comments, skipping deleted users, empty rows and orphans', () => {
    const plan = buildLegacyPostPlan(
      [
        {
          id: 1,
          userId: 5,
          title: 'Goa',
          post: 'Beaches',
          picture: 'users/5/1_a.jpg',
          date: 'November 01 09:00:00 am',
        },
        { id: 2, userId: 5, title: ' ', post: 'Just a status', picture: ' ', date: 'junk' },
        { id: 3, userId: 99, title: 'Deleted user', post: 'x', picture: null, date: null },
        { id: 4, userId: 5, title: '', post: '<p></p>', picture: null, date: null },
      ],
      [
        { id: 10, userId: 6, postId: 1, comment: 'Nice', date: 'November 02 09:00:00 am' },
        { id: 11, userId: 99, postId: 1, comment: 'ghost', date: null },
        { id: 12, userId: 6, postId: 3, comment: 'orphan', date: null },
        { id: 13, userId: 6, postId: 1, comment: '   ', date: null },
      ],
      new Set([5, 6]),
      NOW,
    );
    expect(plan.posts.map((p) => [p.legacyId, p.type, p.title])).toEqual([
      [1, 'story', 'Goa'],
      [2, 'status', null],
    ]);
    expect(plan.posts[0]).toMatchObject({
      picturePath: 'users/5/1_a.jpg',
      publishedDate: '2026-11-01',
      readingTimeMin: 1,
    });
    expect(plan.posts[1]!.createdAt).toEqual(NOW);
    expect(plan.comments.map((c) => c.legacyId)).toEqual([10]);
    expect(plan.skipped).toEqual(
      expect.arrayContaining([
        { kind: 'post', legacyId: 3, reason: 'deleted_or_missing_user' },
        { kind: 'post', legacyId: 4, reason: 'empty' },
        { kind: 'comment', legacyId: 11, reason: 'deleted_or_missing_user' },
        { kind: 'comment', legacyId: 12, reason: 'post_not_imported' },
        { kind: 'comment', legacyId: 13, reason: 'empty' },
      ]),
    );
    expect(plan.stats).toMatchObject({
      posts: 2,
      stories: 1,
      statuses: 1,
      comments: 1,
      undatedRows: 1,
      withPictureCandidate: 1,
    });
  });
});
