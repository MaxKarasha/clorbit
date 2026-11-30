// A skill's orbit: the skill in the centre, what it uses on the inner orbit (and what runs with it, dashed), what
// uses it on the outer one. Arrows say who uses whom. Clicking a neighbour moves the centre there.
import { useMemo, useState, type ReactNode } from 'react';
import type { SkillsReport } from '@shared/api';
import { t, tp } from '../../i18n';
import { cx } from '../../components/ui';
import { starRadius } from './layout';
import { groupColors } from './model';
import { orbitModel, type LinkMode } from './orbit';
import { groupTitle, MapDefs, pathD, Star, trim } from './SkillMap';

type Pt = [number, number];
interface Spot { id: string; k: 'out' | 'in' | 'co'; n?: number; p: Pt }

/** Ellipse radii that leave about `per` units of arc for each of `count` neighbours (ry = 2/3 rx). */
function radii(count: number, min: number, per = 118): [number, number] {
  const rx = Math.max(min, (count * per) / (2 * Math.PI * 0.84));
  return [rx, rx * 0.66];
}

export default function Orbit({ id, report, links, onOpen }: { id: string; report: SkillsReport; links: LinkMode; onOpen(id: string): void }) {
  const [hover, setHover] = useState<string | null>(null);
  const colors = useMemo(() => groupColors(report.skills.map((s) => s.source.group)), [report]);
  const byId = useMemo(() => new Map(report.skills.map((s) => [s.id, s])), [report]);
  const self = byId.get(id);
  const m = useMemo(() => orbitModel(id, report, links), [id, report, links]);
  if (!self) return null;

  const inner = [...m.outs.map((x) => ({ id: x, k: 'out' as const })), ...m.co.map((c) => ({ id: c.id, k: 'co' as const, n: c.n }))];
  const outer = m.ins.map((x) => ({ id: x, k: 'in' as const }));
  const RI = radii(inner.length, 215);
  const RO = radii(outer.length, Math.max(420, RI[0] + 190));
  RO[1] = Math.max(RO[1], RI[1] + 110);
  const C: Pt = [0, 0];
  const place = (list: { id: string; k: Spot['k']; n?: number }[], [rx, ry]: [number, number], off: number): Spot[] =>
    list.map((o, i) => {
      const a = off + (i / Math.max(1, list.length)) * Math.PI * 2;
      return { ...o, p: [C[0] + Math.cos(a) * rx, C[1] + Math.sin(a) * ry] };
    });
  // Outer neighbours sit halfway between the inner ones, so their arrows do not run through an inner star.
  const offIn = -Math.PI / 2 + 0.55;
  const offOut = inner.length ? offIn + Math.PI / inner.length + (outer.length > 1 ? Math.PI / outer.length / 2 : 0) : -Math.PI / 2 + 0.2;
  const spots = [...place(inner, RI, offIn), ...place(outer, RO, offOut)];
  // Without outer neighbours the outer orbit is left out and the picture is sized to the inner one.
  const hasOuter = outer.length > 0;
  const W = (hasOuter ? RO[0] : RI[0]) + 150;
  const H = (hasOuter ? RO[1] : RI[1]) + 95;
  // Many neighbours: the arrow captions appear for the hovered one only, or they pile up around the centre.
  const crowded = spots.length > 8;
  const fr = 15;
  const color = colors.get(self.source.group)!;

  const lines: ReactNode[] = [];
  const tags: ReactNode[] = [];
  for (const o of spots) {
    const s = byId.get(o.id);
    if (!s) continue;
    const r = starRadius(s.uses);
    let p1: Pt, q1: Pt, txt: string;
    const mutual = o.k === 'out' && m.both.includes(o.id);
    if (o.k === 'out') {
      [p1, q1] = trim(C, o.p, r, fr);
      txt = mutual ? t('sk.orbit.mutual') : t('sk.orbit.uses');
    } else if (o.k === 'in') {
      [p1, q1] = trim(o.p, C, fr, r);
      txt = t('sk.orbit.uses');
    } else {
      [p1, q1] = trim(C, o.p, r, fr);
      txt = t('sk.orbit.together', { n: o.n ?? 0 });
    }
    const on = hover === o.id;
    lines.push(
      <path key={`l:${o.id}`} d={pathD(p1, q1)} className={cx('skedge', o.k === 'co' ? 'skedge--co' : 'skedge--ref', 'skedge--orbit', on && 'is-hot', !!hover && !on && 'is-fade')}
        markerEnd={o.k === 'co' ? undefined : `url(#${on ? 'skar-hot' : 'skar'})`} markerStart={mutual ? `url(#${on ? 'skar-hot' : 'skar'})` : undefined} />,
    );
    // The label sits mid-line: clear of the centre's caption and of the neighbour's own label.
    const lx = p1[0] + (q1[0] - p1[0]) * 0.5;
    const ly = p1[1] + (q1[1] - p1[1]) * 0.5;
    if (crowded && !on) continue;
    tags.push(<text key={`t:${o.id}`} x={lx} y={ly - 5} textAnchor="middle" className={cx('skorbit__tag', o.k === 'co' && 'is-co', !!hover && !on && 'is-fade')}>{txt}</text>);
  }

  const name = self.name;
  const empty = !spots.length;
  return (
    <div className="skmap skmap--orbit glass">
      <svg className="skmap__svg" viewBox={`${-W} ${-H} ${2 * W} ${2 * H}`} role="group" aria-label={t('sk.orbit.aria', { name })}>
        <MapDefs />
        <ellipse cx={0} cy={0} rx={RI[0]} ry={RI[1]} className="skorbit__ring" />
        {hasOuter && <ellipse cx={0} cy={0} rx={RO[0]} ry={RO[1]} className="skorbit__ring skorbit__ring--outer" />}
        <text x={-W + 16} y={-H + 26} className="skorbit__head">{t('sk.orbit.inner', { name }).toUpperCase()}</text>
        {hasOuter && <text x={-W + 16} y={-H + 44} className="skorbit__head">{t('sk.orbit.outer', { name }).toUpperCase()}</text>}
        {lines}
        {tags}
        {spots.map((o) => {
          const s = byId.get(o.id);
          if (!s) return null;
          const r = starRadius(s.uses);
          return (
            <Star key={o.id} s={s} x={o.p[0]} y={o.p[1]} color={colors.get(s.source.group)!} fade={!!hover && hover !== o.id}
              label={<text x={o.p[0]} y={o.p[1] + r + 14} textAnchor="middle" className="sknode__label"><title>{s.qualified}</title>{s.name}</text>}
              onEnter={() => setHover(o.id)} onLeave={() => setHover(null)} onClick={() => onOpen(o.id)} />
          );
        })}
        {empty ? (
          <text x={0} y={92} textAnchor="middle" className="skorbit__empty">{t('sk.orbit.alone')}</text>
        ) : (
          <>
            {!m.outs.length && !m.co.length && <text x={RI[0]} y={4} textAnchor="middle" className="skorbit__empty">{t('sk.orbit.noOuts')}</text>}
            {!m.ins.length && <text x={0} y={RI[1] + 62} textAnchor="middle" className="skorbit__empty">{t('sk.orbit.noIns')}</text>}
          </>
        )}
        <circle cx={0} cy={0} r={46} fill="url(#skglow)" opacity={0.3} />
        <circle cx={0} cy={0} r={fr} style={{ fill: color }} />
        <text x={0} y={38} textAnchor="middle" className="skorbit__name">{name}</text>
        <text x={0} y={55} textAnchor="middle" className="skorbit__sub">
          {groupTitle(self)} · {self.uses ? tp('sk.uses', self.uses) : t('sk.map.tipNever')}
        </text>
      </svg>
    </div>
  );
}
