// Skill names listed more than once in a session's skill listing.
import { describe, expect, it } from 'vitest';
import { copyLabels, notificationBody } from '../notifier';
import { skillDuplicatesOf } from '../skill-duplicates';

describe('skillDuplicatesOf', () => {
  it('finds a name listed twice within one session: your own next to a plugin, or two plugins', () => {
    const r = skillDuplicatesOf([
      { sessionId: 's1', project: 'p1', at: 100, skillsByName: { 'ukr-voice': 40, 'kit:ukr-voice': 50, other: 10, 'x:design': 5, 'y:design': 6 } },
    ]);
    expect(r).toEqual([
      { name: 'design', copies: ['x:design', 'y:design'], sessionId: 's1', project: 'p1', at: 100 },
      { name: 'ukr-voice', copies: ['kit:ukr-voice', 'ukr-voice'], sessionId: 's1', project: 'p1', at: 100 },
    ]);
  });

  it('copies in different sessions are not a duplicate (the listing changed in between)', () => {
    expect(skillDuplicatesOf([
      { sessionId: 'old', project: 'p', at: 1, skillsByName: { voice: 1 } },
      { sessionId: 'new', project: 'p', at: 2, skillsByName: { 'kit:voice': 1 } },
    ])).toEqual([]);
  });

  it('keeps the latest session listing it and merges the copies', () => {
    const r = skillDuplicatesOf([
      { sessionId: 'b', project: 'pb', at: 20, skillsByName: { v: 1, 'k:v': 1 } },
      { sessionId: 'a', project: 'pa', at: 10, skillsByName: { v: 1, 'm:v': 1 } },
      { sessionId: 'c', project: 'pc', at: 30 },
    ]);
    expect(r).toEqual([{ name: 'v', copies: ['k:v', 'm:v', 'v'], sessionId: 'b', project: 'pb', at: 20 }]);
  });

  it('names where each copy comes from in the notification', () => {
    expect(copyLabels(['kit:ukr-voice', 'ukr-voice'], 'your own')).toBe('kit, your own');
    expect(notificationBody({ type: 'skill_duplicate', ts: 0, sessionId: null, project: 'p', skill: 'ukr-voice', copies: ['kit:ukr-voice', 'ukr-voice'] }, 'en'))
      .toBe('ukr-voice is now listed more than once: kit, your own');
  });
});
