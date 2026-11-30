import { describe, expect, it } from 'vitest';
import type { SkillRow, SkillsReport } from '@shared/api';
import { orbitModel } from './orbit';

const row = (id: string, refsOut: string[], refsIn: string[]): SkillRow => ({
  id, name: id, qualified: id, source: { kind: 'own', group: 'own', label: 'own' }, description: '', frontmatter: {}, dir: `/x/${id}`,
  bodyBytes: 1, tokensApprox: 1, refsOut, refsIn, uses: 1, sessions: 1, lastUsed: 1, fileCount: 1,
});
const report: SkillsReport = {
  skills: [row('a', ['b', 'c'], ['b', 'd']), row('b', ['a'], ['a']), row('c', [], ['a']), row('d', ['a'], []), row('e', [], []), row('f', [], [])],
  co: [['a', 'f', 3], ['a', 'b', 2]],
  unattributedRuns: {},
  scannedAt: 0,
};

describe('orbitModel', () => {
  it('mutual references are "both", listed once among the outs and not among the ins', () => {
    const m = orbitModel('a', report, 'both');
    expect(m.both).toEqual(['b']);
    expect(m.outs).toEqual(['b', 'c']);
    expect(m.ins).toEqual(['d']);
    expect(m.co).toEqual([{ id: 'f', n: 3 }]); // b is already linked by reference
  });
  it('the link switch decides what is shown', () => {
    expect(orbitModel('a', report, 'ref').co).toEqual([]);
    const co = orbitModel('a', report, 'co');
    expect([co.outs, co.ins, co.both]).toEqual([[], [], []]);
    expect(co.co).toEqual([{ id: 'f', n: 3 }, { id: 'b', n: 2 }]);
  });
  it('an isolated skill has an empty orbit', () => {
    expect(orbitModel('e', report, 'both')).toEqual({ outs: [], ins: [], both: [], co: [] });
  });
});
