// What a skill's orbit shows: the skills it uses (inner orbit), the ones that use it (outer orbit), mutual
// references, and skills used in the same sessions (inner orbit, dashed) that are not linked by reference already.
import type { SkillsReport } from '@shared/api';
import { coOf } from './model';

export type LinkMode = 'ref' | 'co' | 'both';
export const LINK_MODES: LinkMode[] = ['ref', 'co', 'both'];

export interface OrbitModel { outs: string[]; ins: string[]; both: string[]; co: { id: string; n: number }[] }

export function orbitModel(id: string, report: SkillsReport, links: LinkMode): OrbitModel {
  const s = report.skills.find((x) => x.id === id);
  if (!s) return { outs: [], ins: [], both: [], co: [] };
  const refs = links !== 'co';
  const outs = refs ? [...s.refsOut] : [];
  const refsIn = refs ? s.refsIn : [];
  const both = outs.filter((x) => refsIn.includes(x));
  const ins = refsIn.filter((x) => !outs.includes(x));
  const linked = new Set([...outs, ...ins]);
  const co = links !== 'ref' ? coOf(report, id).filter((c) => !linked.has(c.id)) : [];
  return { outs, ins, both, co };
}
