import { describe, expect, it } from 'vitest';
import { mockSkillDetail, mockSkillFile, mockSkills } from './skills';

const range = { from: '2026-11-17', to: '2026-11-30' };

describe('demo skills', () => {
  const r = mockSkills(range, new Date('2026-11-30T12:00:00').getTime());
  const ids = new Set(r.skills.map((s) => s.id));
  it('has every source and only known ids in links', () => {
    expect(new Set(r.skills.map((s) => s.source.kind))).toEqual(new Set(['own', 'plugin', 'synced', 'project']));
    for (const [a, b] of r.co) expect(ids.has(a) && ids.has(b)).toBe(true);
    for (const s of r.skills) for (const x of [...s.refsOut, ...s.refsIn, ...(s.duplicateOf ?? [])]) expect(ids.has(x)).toBe(true);
  });
  it('a detail and a file for every skill', () => {
    for (const s of r.skills) {
      const d = mockSkillDetail(s.id, range)!;
      expect(d.body).toContain(`# ${s.name}`);
      expect(d.series.reduce((n, p) => n + p.uses, 0)).toBe(d.uses);
      expect(mockSkillFile(s.id, 'SKILL.md')?.text).toBeTruthy();
    }
    expect(mockSkillDetail('own:nope', range)).toBeNull();
    expect(mockSkillFile('own:pr-summary', '../x')).toBeNull();
  });
  it('is deterministic', () => {
    expect(mockSkills(range, 1)).toEqual(mockSkills(range, 1));
  });
});
