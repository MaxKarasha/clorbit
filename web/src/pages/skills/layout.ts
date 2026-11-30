// Map layout, pure and deterministic (no randomness, no DOM), ported from the approved prototype (v7):
//  1. inside each group, a force simulation over label-aware boxes (a star and its label) with callers layered above
//     callees, then a hard collision pass until no two boxes overlap;
//  2. groups become rounded rectangles packed together, pulled closer by the number of links between them, with a
//     hard collision pass of their own.
// The same input always gives the same picture, so the map does not jump between visits.

export interface LNode { id: string; label: string; group: string; uses: number }
export interface LEdge { a: string; b: string; kind: 'ref' | 'co' }
export interface Placed { id: string; x: number; y: number; r: number; box: { x: number; y: number; w: number; h: number } }
export interface PlacedGroup { key: string; x: number; y: number; w: number; h: number }
export interface MapLayout { nodes: Map<string, Placed>; groups: PlacedGroup[]; bbox: { x: number; y: number; w: number; h: number } }

/** Star radius by uses in the range. */
export const starRadius = (uses: number): number => (uses ? 4 + Math.sqrt(uses) * 2.6 : 3.4);

/** Label font size the boxes are measured for. */
export const LABEL_PX = 11;

interface Body { id: string; uses: number; x: number; y: number; w: number; h: number; oy: number }
const GA = Math.PI * (3 - Math.sqrt(5));

/**
 * Collision until nothing overlaps. A crowded cluster can trade pushes back and forth for ever; when a round of
 * passes does not settle it, the cluster is spread a little from its centre and the passes go on.
 */
function separate(ns: Body[], pad: number): void {
  for (let round = 0; round < 40; round++) {
    if (collide(ns, pad, 200)) return;
    const cx = ns.reduce((s, n) => s + n.x, 0) / ns.length;
    const cy = ns.reduce((s, n) => s + n.y, 0) / ns.length;
    for (const n of ns) { n.x = cx + (n.x - cx) * 1.04; n.y = cy + (n.y - cy) * 1.04; }
  }
}

/** Pushes overlapping boxes apart along the axis of least overlap. True when nothing overlaps any more. */
function collide(ns: Body[], pad: number, passes: number): boolean {
  for (let p = 0; p < passes; p++) {
    let moved = false;
    for (let i = 0; i < ns.length; i++) {
      const a = ns[i];
      for (let j = i + 1; j < ns.length; j++) {
        const b = ns[j];
        const dx = b.x - a.x;
        const dy = b.y + b.oy - (a.y + a.oy);
        const ox = (a.w + b.w) / 2 + pad - Math.abs(dx);
        if (ox <= 0) continue;
        const oy = (a.h + b.h) / 2 + pad - Math.abs(dy);
        if (oy <= 0) continue;
        moved = true;
        if (ox < oy) {
          const s = ((dx >= 0 ? 1 : -1) * ox) / 2;
          a.x -= s;
          b.x += s;
        } else {
          const s = ((dy >= 0 ? 1 : -1) * oy) / 2;
          a.y -= s;
          b.y += s;
        }
      }
    }
    if (!moved) return true;
  }
  return false;
}

function layoutGroup(ns: Body[], es: [Body, Body, 'ref' | 'co'][], titleW: number): { w: number; h: number } {
  ns.sort((a, b) => b.uses - a.uses || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  // Layer = how deep in the "uses" chain (callers above callees); cycles are cut by a visit guard.
  const out = new Map<Body, Body[]>(ns.map((n) => [n, []]));
  for (const [a, b, k] of es) if (k === 'ref') out.get(a)!.push(b);
  const depth = new Map<Body, number>();
  const dfs = (n: Body, seen: Set<Body>): number => {
    const known = depth.get(n);
    if (known !== undefined) return known;
    let d = 0;
    seen.add(n);
    for (const m of out.get(n)!) if (!seen.has(m)) d = Math.max(d, dfs(m, seen) + 1);
    seen.delete(n);
    depth.set(n, d);
    return d;
  };
  for (const n of ns) dfs(n, new Set());
  const maxD = Math.max(0, ...ns.map((n) => depth.get(n)!));
  ns.forEach((n, i) => {
    const r = 18 * Math.sqrt(i + 0.5);
    n.x = Math.cos(i * GA) * r * 1.6;
    n.y = (maxD - depth.get(n)!) * 34 + Math.sin(i * GA) * 6;
  });
  // Springs on every link; a one-way reference also pushes the caller above the callee.
  const springs = es.map(([a, b, k]) => ({ a, b, down: k === 'ref' && !out.get(b)!.includes(a) }));
  const IT = 360;
  const gy = maxD ? 0.02 : 0.09;
  for (let it = 0; it < IT; it++) {
    const al = 1 - it / IT;
    for (let i = 0; i < ns.length; i++) {
      const a = ns[i];
      for (let j = i + 1; j < ns.length; j++) {
        const b = ns[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let d2 = dx * dx + dy * dy;
        if (d2 < 1) { dx = 1; dy = 0; d2 = 1; }
        const f = (500 * al) / d2;
        const d = Math.sqrt(d2);
        a.x -= (dx / d) * f; a.y -= (dy / d) * f;
        b.x += (dx / d) * f; b.y += (dy / d) * f;
      }
    }
    for (let e = 0; e < springs.length; e++) {
      const { a, b, down } = springs[e];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      const kk = ((d - (a.w + b.w) / 2 - 6) / d) * 0.08 * al;
      a.x += dx * kk; a.y += dy * kk;
      b.x -= dx * kk; b.y -= dy * kk;
      if (down) {
        const want = a.y + 38 - b.y;
        if (want > 0) { a.y -= want * 0.05 * al; b.y += want * 0.05 * al; }
      }
    }
    let my = 0;
    for (let i = 0; i < ns.length; i++) my += ns[i].y;
    my /= ns.length;
    for (let i = 0; i < ns.length; i++) { const n = ns[i]; n.x -= n.x * 0.025 * al; n.y -= (n.y - my) * gy * al; }
    collide(ns, 4, 1);
  }
  separate(ns, 6);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const n of ns) {
    x0 = Math.min(x0, n.x - n.w / 2); x1 = Math.max(x1, n.x + n.w / 2);
    y0 = Math.min(y0, n.y + n.oy - n.h / 2); y1 = Math.max(y1, n.y + n.oy + n.h / 2);
  }
  const PX = 16, PY = 12, TITLE = 22;
  const w = Math.max(x1 - x0 + 2 * PX, titleW + 28);
  const h = y1 - y0 + 2 * PY + TITLE;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2 - TITLE / 2;
  for (const n of ns) { n.x -= cx; n.y -= cy; }
  return { w, h };
}

interface GBody extends Body { ns: Body[] }

function packGroups(gs: GBody[], cross: [GBody, GBody, number][]) {
  gs.sort((a, b) => b.w * b.h - a.w * a.h || (a.id < b.id ? -1 : 1));
  gs.forEach((g, i) => {
    g.oy = 0;
    const r = i ? 120 * Math.sqrt(i) : 0;
    g.x = Math.cos(i * GA) * r * 2.2;
    g.y = Math.sin(i * GA) * r;
  });
  for (let it = 0; it < 600; it++) {
    const al = 1 - it / 600;
    for (const [a, b, w] of cross) {
      const dx = b.x - a.x, dy = b.y - a.y, k = Math.min(0.02, 0.003 * w) * al;
      a.x += dx * k; a.y += dy * k; b.x -= dx * k; b.y -= dy * k;
    }
    for (const g of gs) { g.x -= g.x * 0.025 * al; g.y -= g.y * 0.16 * al; }
    collide(gs, 22, 2);
  }
  separate(gs, 22);
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function layoutConstellations(nodes: LNode[], edges: LEdge[], groupTitle: (g: string) => string, measure: (s: string) => number): MapLayout {
  const bodies = new Map<string, Body & { group: string }>();
  for (const n of [...nodes].sort((a, b) => cmp(a.id, b.id))) {
    const r = starRadius(n.uses);
    const w = Math.max(measure(n.label), 2 * r) + 12;
    const top = r + 4, bot = r + LABEL_PX + 8;
    bodies.set(n.id, { id: n.id, uses: n.uses, group: n.group, x: 0, y: 0, w, h: top + bot, oy: (bot - top) / 2 });
  }
  const es = edges
    .filter((e) => e.a !== e.b && bodies.has(e.a) && bodies.has(e.b))
    .sort((x, y) => cmp(x.a, y.a) || cmp(x.b, y.b) || cmp(x.kind, y.kind));
  const groupKeys = [...new Set([...bodies.values()].map((b) => b.group))].sort(cmp);
  const groups: GBody[] = groupKeys.map((k) => {
    const ns = [...bodies.values()].filter((b) => b.group === k);
    const inner = es.filter((e) => bodies.get(e.a)!.group === k && bodies.get(e.b)!.group === k).map((e): [Body, Body, 'ref' | 'co'] => [bodies.get(e.a)!, bodies.get(e.b)!, e.kind]);
    const size = layoutGroup(ns, inner, measure(groupTitle(k)) * 1.12);
    return { id: k, uses: 0, x: 0, y: 0, oy: 0, ...size, ns };
  });
  const byKey = new Map(groups.map((g) => [g.id, g]));
  const weights = new Map<string, number>();
  for (const e of es) {
    const ga = bodies.get(e.a)!.group, gb = bodies.get(e.b)!.group;
    if (ga === gb) continue;
    const key = [ga, gb].sort(cmp).join('\u0001');
    weights.set(key, (weights.get(key) ?? 0) + 1);
  }
  const cross = [...weights].sort((a, b) => cmp(a[0], b[0])).map(([k, w]): [GBody, GBody, number] => {
    const [a, b] = k.split('\u0001');
    return [byKey.get(a)!, byKey.get(b)!, w];
  });
  packGroups(groups, cross);

  const placed = new Map<string, Placed>();
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const g of groups) {
    x0 = Math.min(x0, g.x - g.w / 2); x1 = Math.max(x1, g.x + g.w / 2);
    y0 = Math.min(y0, g.y - g.h / 2); y1 = Math.max(y1, g.y + g.h / 2);
    for (const n of g.ns) {
      const x = g.x + n.x, y = g.y + n.y;
      placed.set(n.id, { id: n.id, x, y, r: starRadius(n.uses), box: { x: x - n.w / 2, y: y + n.oy - n.h / 2, w: n.w, h: n.h } });
    }
  }
  return {
    nodes: placed,
    groups: groups.map((g) => ({ key: g.id, x: g.x, y: g.y, w: g.w, h: g.h })),
    bbox: groups.length ? { x: x0 - 24, y: y0 - 24, w: x1 - x0 + 48, h: y1 - y0 + 48 } : { x: 0, y: 0, w: 1000, h: 600 },
  };
}

/** Skills on one circle, group after group (in `groupOrder`, unknown groups last), busiest first inside a group. */
export function layoutRing(nodes: LNode[], groupOrder: string[], cx: number, cy: number, r: number): Map<string, { x: number; y: number; angle: number }> {
  const rank = (g: string) => {
    const i = groupOrder.indexOf(g);
    return i < 0 ? groupOrder.length : i;
  };
  const list = [...nodes].sort((a, b) => rank(a.group) - rank(b.group) || cmp(a.group, b.group) || b.uses - a.uses || cmp(a.id, b.id));
  const groupCount = new Set(list.map((n) => n.group)).size;
  const gap = groupCount > 1 ? 0.07 : 0;
  const total = Math.PI * 2 - gap * groupCount;
  const out = new Map<string, { x: number; y: number; angle: number }>();
  let a = -Math.PI / 2;
  let prev: string | null = null;
  for (const n of list) {
    if (prev !== n.group) {
      if (prev !== null) a += gap;
      prev = n.group;
    }
    out.set(n.id, { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, angle: a });
    a += total / Math.max(1, list.length);
  }
  return out;
}
