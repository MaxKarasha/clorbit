// The map overview: constellations (groups as capsules, laid out by layout.ts) or a ring. Hovering a star lights up
// its links and dims the rest; clicking it opens its orbit.
import { useMemo, useRef, useState, type MouseEvent as RMouseEvent, type ReactNode } from 'react';
import type { SkillRow, SkillsReport } from '@shared/api';
import { t, tp, type MsgKey } from '../../i18n';
import { cx } from '../../components/ui';
import { layoutConstellations, layoutRing, LABEL_PX, starRadius, type LEdge, type LNode, type MapLayout } from './layout';
import { groupColors } from './model';
import type { LinkMode } from './orbit';
import { useViewBox, type Box } from './useViewBox';

export type MapForm = 'const' | 'ring';
type Pt = [number, number];

const KIND: Record<string, MsgKey> = { own: 'sk.kind.own', plugin: 'sk.kind.plugin', synced: 'sk.kind.synced', project: 'sk.kind.project' };

let measureCtx: CanvasRenderingContext2D | null = null;
/** Label width in map units (the labels are drawn at LABEL_PX in the UI font). */
export function measureLabel(s: string): number {
  if (!measureCtx && typeof document !== 'undefined') {
    measureCtx = document.createElement('canvas').getContext('2d');
    if (measureCtx) measureCtx.font = `${LABEL_PX}px Inter, ui-sans-serif, system-ui, -apple-system, sans-serif`;
  }
  return measureCtx ? measureCtx.measureText(s).width : s.length * 6.2;
}

export function groupTitle(s: Pick<SkillRow, 'source'>): string {
  if (s.source.kind === 'own') return t('sk.group.own');
  if (s.source.kind === 'synced') return t('sk.group.synced');
  return s.source.label;
}

/** Shortens a segment p→q so it starts rp after p and ends rq (+ arrow room) before q. */
export function trim(p: Pt, q: Pt, rq: number, rp = 0): [Pt, Pt] {
  const dx = q[0] - p[0];
  const dy = q[1] - p[1];
  const d = Math.hypot(dx, dy) || 1;
  return [[p[0] + (dx / d) * rp, p[1] + (dy / d) * rp], [q[0] - (dx / d) * (rq + 3), q[1] - (dy / d) * (rq + 3)]];
}
export const pathD = (p: Pt, q: Pt, c?: Pt | null) => (c ? `M${p[0]},${p[1]} Q${c[0]},${c[1]} ${q[0]},${q[1]}` : `M${p[0]},${p[1]} L${q[0]},${q[1]}`);

export function MapDefs() {
  return (
    <defs>
      {([['skar', 'var(--sk-ref)'], ['skar-hot', '#fff'], ['skar-faint', 'var(--sk-ref-faint)']] as const).map(([id, c]) => (
        <marker key={id} id={id} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" style={{ fill: c }} />
        </marker>
      ))}
      <radialGradient id="skglow">
        <stop offset="0%" stopColor="#fff" />
        <stop offset="100%" stopColor="#fff" stopOpacity="0" />
      </radialGradient>
    </defs>
  );
}

/** A star with its label. */
export function Star({ s, x, y, color, label, fade, onEnter, onMove, onLeave, onClick }: {
  s: SkillRow; x: number; y: number; color: string; label: ReactNode; fade?: boolean;
  onEnter?(e: RMouseEvent): void; onMove?(e: RMouseEvent): void; onLeave?(): void; onClick?(): void;
}) {
  const r = starRadius(s.uses);
  const off = s.source.enabled === false;
  return (
    <g
      className={cx('sknode', fade && 'is-fade', !s.uses && 'is-quiet', off && 'is-off')}
      style={{ ['--g' as string]: color }}
      role="button"
      tabIndex={0}
      aria-label={s.qualified}
      onMouseEnter={onEnter}
      onMouseMove={onMove}
      onMouseLeave={onLeave}
      onFocus={(e) => onEnter?.(e as unknown as RMouseEvent)}
      onBlur={onLeave}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick?.();
        }
      }}
    >
      {s.uses > 0 && !off && <circle cx={x} cy={y} r={r * 2.2} className="sknode__glow" />}
      <circle cx={x} cy={y} r={r} className="sknode__star" />
      <circle cx={x} cy={y} r={Math.max(r + 6, 12)} className="sknode__hit" />
      {label}
    </g>
  );
}

interface Tip { x: number; y: number; id: string }

function TipBox({ tip, report, stage }: { tip: Tip; report: SkillsReport; stage: HTMLDivElement | null }) {
  const s = report.skills.find((x) => x.id === tip.id);
  if (!s) return null;
  const co = report.co.filter(([a, b]) => a === s.id || b === s.id).length;
  const w = stage?.clientWidth ?? 1000;
  const left = tip.x > w - 340 ? tip.x - 330 : tip.x + 14;
  return (
    <div className="sktip" style={{ left, top: tip.y + 14 }} role="tooltip">
      <b>{s.qualified}</b> <span className="muted">· {groupTitle(s)} ({t(KIND[s.source.kind])})</span>
      <div>{s.uses ? t('sk.map.tipUses', { uses: tp('sk.uses', s.uses) }) : <span className="muted">{t('sk.map.tipNever')}</span>}</div>
      <div className="muted">{t('sk.map.tipLinks', { out: s.refsOut.length, in: s.refsIn.length })}{co ? ` · ${t('sk.map.tipCo', { n: co })}` : ''}</div>
      {s.source.enabled === false && <div className="muted">{t('sk.map.tipDisabled')}</div>}
      <div className="muted">{t('sk.map.tipClick')}</div>
    </div>
  );
}

function edgesOf(report: SkillsReport): LEdge[] {
  const out: LEdge[] = [];
  for (const s of report.skills) for (const b of s.refsOut) out.push({ a: s.id, b, kind: 'ref' });
  for (const [a, b] of report.co) out.push({ a, b, kind: 'co' });
  return out;
}

const layoutMemo = new Map<string, MapLayout>();
function constellations(report: SkillsReport): MapLayout {
  const nodes: LNode[] = report.skills.map((s) => ({ id: s.id, label: s.name, group: s.source.group, uses: s.uses }));
  const edges = edgesOf(report);
  const titles = new Map<string, string>();
  for (const s of report.skills) {
    const g = s.source.group;
    if (!titles.has(g)) titles.set(g, `${groupTitle(s).toUpperCase()}   ${t(KIND[s.source.kind])} · ${report.skills.filter((x) => x.source.group === g).length}`);
  }
  const key = JSON.stringify([nodes.map((n) => [n.id, n.uses, n.group]), edges.map((e) => [e.a, e.b, e.kind]), [...titles]]);
  let L = layoutMemo.get(key);
  if (!L) {
    L = layoutConstellations(nodes, edges, (g) => titles.get(g) ?? g, measureLabel);
    if (layoutMemo.size > 8) layoutMemo.clear();
    layoutMemo.set(key, L);
  }
  return L;
}

function visibleEdges(report: SkillsReport, links: LinkMode): LEdge[] {
  return edgesOf(report).filter((e) => (e.kind === 'ref' ? links !== 'co' : links !== 'ref'));
}

export default function SkillMap({ report, form, links, onOpen }: { report: SkillsReport; form: MapForm; links: LinkMode; onOpen(id: string): void }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [tip, setTip] = useState<Tip | null>(null);
  const colors = useMemo(() => groupColors(report.skills.map((s) => s.source.group)), [report]);
  const byId = useMemo(() => new Map(report.skills.map((s) => [s.id, s])), [report]);
  const edges = useMemo(() => visibleEdges(report, links), [report, links]);

  // Positions for either form.
  const geo = useMemo(() => {
    if (form === 'const') {
      const L = constellations(report);
      const pos = new Map([...L.nodes].map(([id, p]) => [id, { x: p.x, y: p.y }]));
      return { pos, box: L.bbox as Box, L, ring: null };
    }
    const order = [...new Set(report.skills.map((s) => s.source.group))].sort((a, b) => {
      const rank = (g: string) => (g === 'own' ? 0 : g.startsWith('plugin:') ? 1 : g === 'synced' ? 2 : 3);
      return rank(a) - rank(b) || a.localeCompare(b);
    });
    const R = Math.max(230, report.skills.length * 3.1);
    const nodes: LNode[] = report.skills.map((s) => ({ id: s.id, label: s.name, group: s.source.group, uses: s.uses }));
    const ring = layoutRing(nodes, order, 0, 0, R);
    const longest = Math.max(60, ...report.skills.map((s) => measureLabel(s.name) * 0.88));
    const M = R + 18 + longest;
    return { pos: new Map([...ring].map(([id, p]) => [id, { x: p.x, y: p.y }])), box: { x: -M, y: -M, w: 2 * M, h: 2 * M }, L: null, ring: { R, order, at: ring } };
  }, [report, form]);

  const view = useViewBox(svgRef, geo.box, true);
  const lod = form === 'const' && view.scale < 0.55;

  const near = useMemo(() => {
    if (!hover) return null;
    const set = new Set([hover]);
    for (const e of edges) if (e.a === hover || e.b === hover) { set.add(e.a); set.add(e.b); }
    return set;
  }, [hover, edges]);

  const enter = (id: string) => (e: RMouseEvent) => {
    if (view.dragging) return;
    setHover(id);
    place(id, e);
  };
  const place = (id: string, e: RMouseEvent) => {
    const r = stageRef.current?.getBoundingClientRect();
    if (!r || view.dragging) return;
    const ne = e.nativeEvent as MouseEvent | FocusEvent;
    if ('clientX' in ne && ne.clientX) setTip({ id, x: ne.clientX - r.left, y: ne.clientY - r.top });
    else {
      const p = (e.currentTarget as SVGGElement).getBoundingClientRect();
      setTip({ id, x: p.left - r.left + p.width / 2, y: p.top - r.top + p.height / 2 });
    }
  };
  const leave = () => {
    setHover(null);
    setTip(null);
  };
  const open = (id: string) => () => {
    if (view.wasDrag()) return;
    leave();
    onOpen(id);
  };

  const edgeEls = edges.map((e, i) => {
    const a = geo.pos.get(e.a);
    const b = geo.pos.get(e.b);
    const sa = byId.get(e.a);
    const sb = byId.get(e.b);
    if (!a || !b || !sa || !sb) return null;
    const p: Pt = [a.x, a.y];
    const q: Pt = [b.x, b.y];
    let ctrl: Pt | null = null;
    const cross = sa.source.group !== sb.source.group;
    if (form === 'ring') ctrl = [(p[0] + q[0]) / 2 * 0.2, (p[1] + q[1]) / 2 * 0.2];
    else if (cross) {
      const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2, dx = q[0] - p[0], dy = q[1] - p[1];
      ctrl = [mx - dy * 0.12, my + dx * 0.12];
    }
    let d: string;
    if (e.kind === 'ref') {
      const rq = starRadius(sb.uses);
      const [p1] = trim(p, ctrl ?? q, rq);
      const q1 = trim(ctrl ?? p, q, rq)[1];
      d = pathD(p1, q1, ctrl);
    } else d = pathD(p, q, ctrl);
    const on = !!hover && (e.a === hover || e.b === hover);
    const faint = form === 'const' && cross;
    return (
      <path
        key={`${e.kind}:${e.a}:${e.b}:${i}`}
        d={d}
        className={cx('skedge', `skedge--${e.kind}`, faint && 'is-faint', on && 'is-hot', !!hover && !on && 'is-fade')}
        markerEnd={e.kind === 'ref' ? `url(#${on ? 'skar-hot' : faint ? 'skar-faint' : 'skar'})` : undefined}
      />
    );
  });

  const nodeEls = report.skills.map((s) => {
    const p = geo.pos.get(s.id);
    if (!p) return null;
    const r = starRadius(s.uses);
    let label: ReactNode;
    if (form === 'const') {
      label = <text x={p.x} y={p.y + r + LABEL_PX + 2} textAnchor="middle" className="sknode__label">{s.name}</text>;
    } else {
      const an = geo.ring!.at.get(s.id)!.angle;
      const right = Math.cos(an) >= 0;
      const R = geo.ring!.R + 12;
      const lx = Math.cos(an) * R, ly = Math.sin(an) * R;
      label = (
        <text x={lx} y={ly + 3.5} textAnchor={right ? 'start' : 'end'} className="sknode__label sknode__label--ring" transform={`rotate(${(an * 180) / Math.PI + (right ? 0 : 180)} ${lx} ${ly})`}>
          {s.name}
        </text>
      );
    }
    return (
      <Star key={s.id} s={s} x={p.x} y={p.y} color={colors.get(s.source.group)!} label={label} fade={!!near && !near.has(s.id)}
        onEnter={enter(s.id)} onMove={(e) => place(s.id, e)} onLeave={leave} onClick={open(s.id)} />
    );
  });

  let groupEls: ReactNode = null;
  if (form === 'const' && geo.L) {
    groupEls = geo.L.groups.map((g) => {
      const any = report.skills.find((s) => s.source.group === g.key)!;
      const c = colors.get(g.key)!;
      const count = report.skills.filter((s) => s.source.group === g.key).length;
      return (
        <g key={g.key} className={cx('skgroup', !!hover && 'is-fade')} style={{ ['--g' as string]: c }}>
          <rect x={g.x - g.w / 2} y={g.y - g.h / 2} width={g.w} height={g.h} rx={Math.min(26, g.h / 3)} />
          <text x={g.x - g.w / 2 + 14} y={g.y - g.h / 2 + 18} className="skgroup__title">
            {groupTitle(any).toUpperCase()}
            <tspan className="skgroup__kind">{`   ${t(KIND[any.source.kind])} · ${count}`}</tspan>
          </text>
        </g>
      );
    });
  } else if (geo.ring) {
    const { R, order, at } = geo.ring;
    groupEls = order.map((g) => {
      const as = report.skills.filter((s) => s.source.group === g).map((s) => at.get(s.id)!.angle);
      if (!as.length) return null;
      const a0 = Math.min(...as) - 0.02, a1 = Math.max(...as) + 0.02, r = R - 12;
      return (
        <path key={g} className={cx('skarc', !!hover && 'is-fade')} style={{ ['--g' as string]: colors.get(g) }}
          d={`M${Math.cos(a0) * r},${Math.sin(a0) * r} A${r},${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${Math.cos(a1) * r},${Math.sin(a1) * r}`} />
      );
    });
  }

  return (
    <div ref={stageRef} className={cx('skmap glass', view.dragging && 'is-dragging')}>
      <svg
        ref={svgRef}
        className={cx('skmap__svg', lod && 'is-lod')}
        viewBox={`${view.vb.x} ${view.vb.y} ${view.vb.w} ${view.vb.h}`}
        role="group"
        aria-label={t('sk.map.aria')}
      >
        <MapDefs />
        <g>{groupEls}</g>
        <g>{edgeEls}</g>
        <g>{nodeEls}</g>
      </svg>
      {tip && <TipBox tip={tip} report={report} stage={stageRef.current} />}
      <div className="skmap__zoom">
        <button type="button" onClick={view.zoomIn} aria-label={t('sk.map.zoomIn')} title={t('sk.map.zoomIn')}>+</button>
        <button type="button" onClick={view.zoomOut} aria-label={t('sk.map.zoomOut')} title={t('sk.map.zoomOut')}>−</button>
        <button type="button" onClick={view.fit} aria-label={t('sk.map.fit')} title={t('sk.map.fit')}>⤢</button>
      </div>
      <div className="skmap__legend" aria-hidden>
        {links !== 'co' && <span><svg viewBox="0 0 26 8"><path d="M1,4 L22,4" className="skedge skedge--ref" markerEnd="url(#skar)" /></svg>{t('sk.map.legend.ref')}</span>}
        {links !== 'ref' && <span><svg viewBox="0 0 26 8"><path d="M1,4 L25,4" className="skedge skedge--co" /></svg>{t('sk.map.legend.co')}</span>}
        <span>{t('sk.map.legend.size')}</span>
        {report.skills.some((s) => s.source.enabled === false) && <span>{t('sk.map.legend.off')}</span>}
      </div>
      <div className="skmap__hint">{form === 'const' ? t('sk.map.hint') : t('sk.map.hintRing')}</div>
    </div>
  );
}
