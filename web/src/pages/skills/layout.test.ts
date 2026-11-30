import { describe, expect, it } from 'vitest';
import { layoutConstellations, layoutRing, starRadius, type LEdge, type LNode, type MapLayout } from './layout';
import { V7_CO, V7_NODES, V7_REFS, V7_TITLES } from './layout.fixture';

const measure = (s: string) => s.length * 6.2;
const v7Nodes: LNode[] = V7_NODES.map(([id, group, uses]) => ({ id, label: id, group, uses }));
const v7Edges: LEdge[] = [...V7_REFS.map(([a, b]): LEdge => ({ a, b, kind: 'ref' })), ...V7_CO.map(([a, b]): LEdge => ({ a, b, kind: 'co' }))];
const title = (g: string) => V7_TITLES[g] ?? g;

type Rect = { x: number; y: number; w: number; h: number };
const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w - 0.01 && b.x < a.x + a.w - 0.01 && a.y < b.y + b.h - 0.01 && b.y < a.y + a.h - 0.01;
function countOverlaps(L: MapLayout): { nodes: number; groups: number } {
  const boxes = [...L.nodes.values()].map((p) => p.box);
  let nodes = 0;
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) if (overlaps(boxes[i], boxes[j])) nodes++;
  const gs = L.groups.map((g) => ({ x: g.x - g.w / 2, y: g.y - g.h / 2, w: g.w, h: g.h }));
  let groups = 0;
  for (let i = 0; i < gs.length; i++) for (let j = i + 1; j < gs.length; j++) if (overlaps(gs[i], gs[j])) groups++;
  return { nodes, groups };
}

/** A seeded generator for the big case (the layout itself must not use randomness). */
function seeded(seed: number) {
  let a = seed;
  return () => ((a = (a * 1664525 + 1013904223) >>> 0) / 4294967296);
}

describe('layoutConstellations', () => {
  it('the v7 dataset: no two labels or groups overlap, every node inside its group', () => {
    const L = layoutConstellations(v7Nodes, v7Edges, title, measure);
    expect(L.nodes.size).toBe(v7Nodes.length);
    expect(countOverlaps(L)).toEqual({ nodes: 0, groups: 0 });
    for (const n of v7Nodes) {
      const p = L.nodes.get(n.id)!;
      const g = L.groups.find((x) => x.key === n.group)!;
      expect(p.box.x).toBeGreaterThanOrEqual(g.x - g.w / 2 - 0.01);
      expect(p.box.x + p.box.w).toBeLessThanOrEqual(g.x + g.w / 2 + 0.01);
    }
    expect(L.bbox.w).toBeGreaterThan(0);
  });

  it('is deterministic', () => {
    const a = layoutConstellations(v7Nodes, v7Edges, title, measure);
    const b = layoutConstellations([...v7Nodes].reverse(), [...v7Edges].reverse(), title, measure);
    for (const n of v7Nodes) expect(b.nodes.get(n.id)).toEqual(a.nodes.get(n.id));
  });

  it('puts a caller above its callee inside a group', () => {
    const nodes: LNode[] = ['a', 'b', 'c', 'd'].map((id) => ({ id, label: id, group: 'g', uses: 1 }));
    const L = layoutConstellations(nodes, [{ a: 'a', b: 'b', kind: 'ref' }, { a: 'b', b: 'c', kind: 'ref' }], () => 'G', measure);
    expect(L.nodes.get('a')!.y).toBeLessThan(L.nodes.get('b')!.y);
    expect(L.nodes.get('b')!.y).toBeLessThan(L.nodes.get('c')!.y);
  });

  it('300 skills in 12 groups: no overlaps, in a few hundred ms at most', () => {
    const rnd = seeded(42);
    const nodes: LNode[] = Array.from({ length: 300 }, (_, i) => ({ id: `s${i}`, label: `skill-${i}-${'x'.repeat(Math.floor(rnd() * 14))}`, group: `g${i % 12}`, uses: Math.floor(rnd() * 30) }));
    const edges: LEdge[] = Array.from({ length: 420 }, () => ({ a: `s${Math.floor(rnd() * 300)}`, b: `s${Math.floor(rnd() * 300)}`, kind: rnd() < 0.7 ? 'ref' : 'co' }) as LEdge).filter((e) => e.a !== e.b);
    // CPU time of this process: wall time on a busy machine says more about the machine than about the layout.
    const c0 = process.cpuUsage();
    const L = layoutConstellations(nodes, edges, (g) => g.toUpperCase(), measure);
    const c = process.cpuUsage(c0);
    const ms = (c.user + c.system) / 1000;
    expect(countOverlaps(L)).toEqual({ nodes: 0, groups: 0 });
    // ≈ 90 ms of CPU once the JIT is warm; a cold first run on a loaded machine takes 2–3× that. The bound catches
    // algorithmic regressions (collisions that never settle cost 700 ms+), not machine noise.
    expect(ms).toBeLessThan(400);
  });
});

describe('layoutRing and starRadius', () => {
  it('places groups in order around the circle', () => {
    const m = layoutRing(v7Nodes, ['own', 'superpowers'], 0, 0, 200);
    expect(m.size).toBe(v7Nodes.length);
    for (const p of m.values()) expect(Math.hypot(p.x, p.y)).toBeCloseTo(200, 5);
    const first = [...m.entries()].sort((a, b) => a[1].angle - b[1].angle)[0][0];
    expect(v7Nodes.find((n) => n.id === first)!.group).toBe('own');
  });
  it('grows with use', () => {
    expect(starRadius(0)).toBe(3.4);
    expect(starRadius(1)).toBeCloseTo(6.6);
    expect(starRadius(16)).toBeGreaterThan(starRadius(4));
  });
});
