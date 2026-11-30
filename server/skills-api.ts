// GET /api/skills*: the skill inventory joined with usage from the transcripts (Skill tool calls and slash
// commands), co-usage per session, inverse references, and the read-only file viewer. Paths are always rebuilt
// from the inventory; a request never names a path of its own.
import fs from 'node:fs';
import path from 'node:path';
import type { Range, SkillDef, SkillDetail, SkillFileText, SkillRow, SkillsReport } from '../shared/api.ts';
import { familyOf, gitRootOf, skillInventory } from './skills';
import type { Store } from './store';

const MAX_TEXT = 256 * 1024;

interface Usage { uses: number; sessions: Set<string>; last: number; byDay: Map<string, number> }
interface Joined { usage: Map<string, Usage>; co: [string, string, number][]; unattributed: Record<string, number> }

/** A moment within `date` for day-level counters: the file's last activity, capped to that day. */
function dayTs(date: string, lastTs: number): number {
  const [y, m, d] = date.split('-').map(Number);
  const start = new Date(y, m - 1, d).getTime();
  return Math.max(start, Math.min(lastTs || start, new Date(y, m - 1, d + 1).getTime() - 1));
}

/** Resolves a recorded skill name to one inventory id for a session that ran in `cwd`. */
function resolver(inv: SkillDef[]) {
  const byQualified = new Map<string, SkillDef[]>();
  for (const s of inv) {
    const l = byQualified.get(s.qualified);
    if (l) l.push(s); else byQualified.set(s.qualified, [s]);
  }
  const familyMemo = new Map<string, string>();
  const familyOfCwd = (cwd: string) => {
    let f = familyMemo.get(cwd);
    if (f === undefined) familyMemo.set(cwd, (f = familyOf(gitRootOf(cwd))));
    return f;
  };
  const rootOf = (dir: string) => path.dirname(path.dirname(path.dirname(dir))); // <root>/.claude/skills/<name>
  const inside = (cwd: string, s: SkillDef) =>
    [s.dir, ...(s.copies ?? []).map((c) => c.dir)].some((d) => {
      const r = rootOf(d);
      return cwd === r || cwd.startsWith(r + path.sep);
    });
  // 'ambiguous' = known name, several candidates, none fits; null = not a skill.
  return (name: string, cwd: string | null): string | 'ambiguous' | null => {
    const cands = byQualified.get(name);
    if (!cands?.length) return null;
    if (cands.length === 1) return cands[0].id;
    const own = cands.find((c) => c.source.kind === 'own');
    if (own) return own.id;
    if (cwd) {
      const here = cands.filter((c) => inside(cwd, c));
      if (here.length === 1) return here[0].id;
      const fam = familyOfCwd(cwd);
      const same = cands.filter((c) => c.source.family === fam);
      if (same.length === 1) return same[0].id;
    }
    return 'ambiguous';
  };
}

let memo: { store: Store; version: number; key: string; inv: SkillDef[]; v: Joined } | null = null;

function join(store: Store, range: Range, inv: SkillDef[]): Joined {
  const key = `${range.from}:${range.to}`;
  if (memo && memo.store === store && memo.version === store.version && memo.key === key && memo.inv === inv) return memo.v;
  const resolve = resolver(inv);
  const usage = new Map<string, Usage>();
  const perSession = new Map<string, Set<string>>();
  const unattributed: Record<string, number> = {};
  const get = (id: string) => {
    let u = usage.get(id);
    if (!u) usage.set(id, (u = { uses: 0, sessions: new Set(), last: 0, byDay: new Map() }));
    return u;
  };
  for (const s of store.files.values()) {
    for (const [date, b] of Object.entries(s.days)) {
      const inRange = date >= range.from && date <= range.to;
      const names: [string, number][] = [...Object.entries(b.skillLoads), ...Object.entries(b.commandRuns ?? {})];
      for (const [name, n] of names) {
        if (n <= 0) continue;
        const id = resolve(name, s.cwd);
        if (id === null) continue;
        if (id === 'ambiguous') {
          if (inRange) unattributed[name] = (unattributed[name] ?? 0) + n;
          continue;
        }
        const u = get(id);
        u.last = Math.max(u.last, dayTs(date, s.lastTs));
        if (!inRange) continue;
        u.uses += n;
        u.sessions.add(s.sessionId);
        u.byDay.set(date, (u.byDay.get(date) ?? 0) + n);
        let set = perSession.get(s.sessionId);
        if (!set) perSession.set(s.sessionId, (set = new Set()));
        set.add(id);
      }
    }
  }
  const pairs = new Map<string, number>();
  for (const set of perSession.values()) {
    const ids = [...set].sort();
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const k = `${ids[i]}\u0001${ids[j]}`;
      pairs.set(k, (pairs.get(k) ?? 0) + 1);
    }
  }
  const co: [string, string, number][] = [];
  for (const [k, n] of pairs) if (n >= 2) { const [a, b] = k.split('\u0001'); co.push([a, b, n]); }
  co.sort((x, y) => y[2] - x[2] || x[0].localeCompare(y[0]) || x[1].localeCompare(y[1]));
  const v = { usage, co, unattributed };
  memo = { store, version: store.version, key, inv, v };
  return v;
}

function refsInOf(inv: SkillDef[]): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const s of inv) for (const r of s.refsOut) {
    const l = m.get(r);
    if (l) l.push(s.id); else m.set(r, [s.id]);
  }
  for (const l of m.values()) l.sort();
  return m;
}

const facts = (u: Usage | undefined) => ({ uses: u?.uses ?? 0, sessions: u?.sessions.size ?? 0, lastUsed: u?.last || null });

export function skillsReport(store: Store, range: Range, inv: SkillDef[] = skillInventory(store)): SkillsReport {
  const j = join(store, range, inv);
  const refsIn = refsInOf(inv);
  const skills: SkillRow[] = inv.map(({ files, ...s }) => ({ ...s, ...facts(j.usage.get(s.id)), refsIn: refsIn.get(s.id) ?? [], fileCount: files.length }));
  return { skills, co: j.co, unattributedRuns: j.unattributed, scannedAt: Date.now() };
}

/** A skill's file as an absolute path, only when it is one of the skill's listed files and stays inside its folder. */
export function resolveSkillPath(def: SkillDef, rel = 'SKILL.md'): string | null {
  if (!rel || path.isAbsolute(rel) || rel.includes('\0') || rel.split(/[\\/]/).includes('..')) return null;
  if (rel !== 'SKILL.md' && !def.files.some((f) => f.rel === rel)) return null;
  try {
    const root = fs.realpathSync(def.dir);
    const real = fs.realpathSync(path.join(def.dir, rel));
    if (!real.startsWith(root + path.sep)) return null;
    if (!fs.statSync(real).isFile()) return null;
    return path.join(def.dir, rel);
  } catch {
    return null;
  }
}

function readLimited(file: string): { text: string; truncated: boolean; binary: boolean } {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(MAX_TEXT + 1);
    const n = fs.readSync(fd, buf, 0, MAX_TEXT + 1, 0);
    const head = buf.subarray(0, Math.min(n, 8192));
    if (head.includes(0)) return { text: '', truncated: false, binary: true };
    return { text: buf.subarray(0, Math.min(n, MAX_TEXT)).toString('utf8'), truncated: n > MAX_TEXT, binary: false };
  } finally {
    fs.closeSync(fd);
  }
}

export function skillDetail(store: Store, id: string, range: Range, inv: SkillDef[] = skillInventory(store)): SkillDetail | null {
  const def = inv.find((s) => s.id === id);
  if (!def) return null;
  const u = join(store, range, inv).usage.get(id);
  const file = resolveSkillPath(def);
  const r = file ? readLimited(file) : { text: '', truncated: false, binary: false };
  const series = [...(u?.byDay ?? [])].sort((a, b) => a[0].localeCompare(b[0])).map(([date, uses]) => ({ date, uses }));
  return { ...def, ...facts(u), refsIn: refsInOf(inv).get(id) ?? [], body: r.binary ? '' : r.text, truncated: r.truncated, series };
}

export function skillFile(store: Store, id: string, rel: string, inv: SkillDef[] = skillInventory(store)): SkillFileText | null {
  const def = inv.find((s) => s.id === id);
  const file = def && resolveSkillPath(def, rel);
  if (!file) return null;
  const r = readLimited(file);
  if (r.binary) return { rel, binary: true };
  return r.truncated ? { rel, text: r.text, truncated: true } : { rel, text: r.text };
}
