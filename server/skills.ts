// Skill inventory, read-only: own skills (~/.claude/skills), skills synced from claude.ai (~/.claude/skills/synced),
// plugin skills (the install paths in installed_plugins.json) and project skills (<project>/.claude/skills of every
// folder Clorbit knows from transcripts, merged per repo). Explicit references between skills come from their .md files.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { SkillDef, SkillFile, SkillSource } from '../shared/api.ts';
import { CLAUDE_DIR, readSettings } from './config';
import type { Store } from './store';

export interface SkillScanEnv {
  claudeDir: string;
  /** Folders sessions ran in; their `.claude/skills` (and their repo root's) are scanned. */
  projectDirs: string[];
  /** enabledPlugins of the user settings. */
  userEnabledPlugins: Record<string, boolean>;
}

const MAX_FILES = 200;
const MAX_REF_TEXT = 1024 * 1024;
const SKIP_DIRS = new Set(['node_modules', '.git']);

// ---------- small fs helpers ----------

const isDir = (p: string) => {
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
};
const readText = (p: string): string | null => {
  try { return fs.readFileSync(p, 'utf8'); } catch { return null; }
};
const subdirs = (p: string): string[] => {
  try {
    return fs.readdirSync(p, { withFileTypes: true })
      .filter((d) => (d.isDirectory() || d.isSymbolicLink()) && !d.name.startsWith('.') && isDir(path.join(p, d.name)))
      .map((d) => d.name)
      .sort();
  } catch {
    return [];
  }
};

// ---------- frontmatter ----------

/** Flat `key: value` frontmatter between leading `---` lines; indented lines continue the value above. */
export function parseFrontmatter(text: string): { fm: Record<string, string>; body: string } {
  const t = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const m = /^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(t);
  if (!m) return { fm: {}, body: t };
  const fm: Record<string, string> = {};
  let key: string | null = null;
  for (const ln of m[1].split('\n')) {
    const kv = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(ln);
    if (kv) {
      key = kv[1];
      fm[key] = /^[|>][+-]?$/.test(kv[2].trim()) ? '' : kv[2].trim();
    } else if (key && /^\s+\S/.test(ln)) {
      fm[key] = fm[key] ? `${fm[key]} ${ln.trim()}` : ln.trim();
    }
  }
  for (const k of Object.keys(fm)) {
    const v = fm[k];
    if (v.length >= 2 && ((v[0] === '"' && v.endsWith('"')) || (v[0] === "'" && v.endsWith("'")))) fm[k] = v.slice(1, -1);
  }
  return { fm, body: t.slice(m[0].length) };
}

// ---------- a skill folder, cached by SKILL.md path + mtime + size ----------

interface Folder { fm: Record<string, string>; text: string; tokens: string[]; files: SkillFile[]; bytes: number; mtime: number; hash: string }
const folderCache = new Map<string, { key: string; v: Folder }>();

/** Files of a skill folder with their mtimes (the mtime stays on the server, for the caches). */
function listFiles(dir: string): (SkillFile & { mtime: number })[] {
  const out: (SkillFile & { mtime: number })[] = [];
  const walk = (d: string, rel: string) => {
    let ents: fs.Dirent[];
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    ents.sort((a, b) => (a.name === 'SKILL.md' ? -1 : b.name === 'SKILL.md' ? 1 : a.name.localeCompare(b.name)));
    for (const e of ents) {
      if (out.length >= MAX_FILES) return;
      if (SKIP_DIRS.has(e.name) || e.name === '.DS_Store') continue;
      const abs = path.join(d, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(abs, r);
      else if (e.isFile()) {
        let bytes = 0;
        let mtime = 0;
        try { const st = fs.statSync(abs); bytes = st.size; mtime = st.mtimeMs; } catch { /* gone */ }
        out.push({ rel: r, bytes, mtime });
      }
    }
  };
  walk(dir, '');
  return out;
}

/** Reference tokens of one .md file, re-read only when its own mtime or size changes. */
const mdTokens = new Map<string, { key: string; tokens: string[] }>();
function tokensOf(file: string, key: string): string[] {
  const hit = mdTokens.get(file);
  if (hit && hit.key === key) return hit.tokens;
  const tokens = refTokens(readText(file) ?? '');
  mdTokens.set(file, { key, tokens });
  return tokens;
}

/**
 * A skill folder. The file list is read on every scan (the inventory itself is rescanned at most every 30 s), so
 * added and removed files show up; SKILL.md and the other .md files are re-read only when their mtime or size change.
 */
function readFolder(dir: string): Folder | null {
  const file = path.join(dir, 'SKILL.md');
  let st: fs.Stats;
  try { st = fs.statSync(file); } catch { return null; }
  if (!st.isFile()) return null;
  const listed = listFiles(dir);
  const files: SkillFile[] = listed.map(({ rel, bytes }) => ({ rel, bytes }));
  const key = `${st.mtimeMs}:${st.size}|` + listed.map((f) => `${f.rel}:${f.bytes}:${f.mtime}`).join('|');
  const hit = folderCache.get(dir);
  if (hit && hit.key === key) return hit.v;
  const text = readText(file) ?? '';
  const { fm } = parseFrontmatter(text);
  const tokens = new Set(refTokens(text));
  let budget = text.length;
  for (const f of listed) {
    if (f.rel === 'SKILL.md' || !f.rel.endsWith('.md') || budget + f.bytes > MAX_REF_TEXT) continue;
    budget += f.bytes;
    for (const tok of tokensOf(path.join(dir, f.rel), `${f.bytes}:${f.mtime}`)) tokens.add(tok);
  }
  const v: Folder = { fm, text, tokens: [...tokens], files, bytes: st.size, mtime: st.mtimeMs, hash: createHash('sha1').update(text).digest('hex') };
  folderCache.set(dir, { key, v });
  return v;
}

function def(id: string, name: string, qualified: string, source: SkillSource, dir: string, f: Folder): SkillDef {
  return {
    id, name, qualified, source, dir,
    description: f.fm.description ?? '',
    frontmatter: f.fm,
    files: f.files,
    bodyBytes: f.bytes,
    tokensApprox: Math.round(f.text.length / 3.6),
    refsOut: [],
  };
}

// ---------- project families ----------

/** The origin URL as host/owner/repo: no scheme, user or .git; ':' of scp-like URLs becomes '/'. */
export function normalizeRemote(url: string): string {
  let u = url.trim().replace(/\.git\/?$/, '').replace(/\/+$/, '');
  u = u.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
  u = u.replace(/^[^@/]+@/, '');
  u = u.replace(/^([^/:]+):(\d+)\//, '$1/').replace(/^([^/:]+):/, '$1/');
  const i = u.indexOf('/');
  return i < 0 ? u.toLowerCase() : u.slice(0, i).toLowerCase() + u.slice(i);
}

function gitConfigOf(dir: string): string | null {
  const dotGit = path.join(dir, '.git');
  if (isDir(dotGit)) return readText(path.join(dotGit, 'config'));
  const link = readText(dotGit);
  const m = link && /^gitdir:\s*(.+)$/m.exec(link);
  if (!m) return null;
  const gitdir = path.resolve(dir, m[1].trim());
  const common = readText(path.join(gitdir, 'commondir'));
  return readText(path.join(common ? path.resolve(gitdir, common.trim()) : gitdir, 'config'));
}

/** A folder's repo family: its normalized origin URL, or the folder's name without git / without an origin. */
export function familyOf(dir: string): string {
  const cfg = gitConfigOf(dir);
  if (cfg) {
    const sec = /\[remote "origin"\]([\s\S]*?)(?=\n\[|$)/.exec(cfg);
    const url = sec && /^\s*url\s*=\s*(.+)$/m.exec(sec[1]);
    if (url) return normalizeRemote(url[1]);
  }
  return path.basename(dir);
}

/** The repo root a folder sits in (the folder itself when it is not inside a git repo). */
export function gitRootOf(dir: string): string {
  const r = projectRoots(dir);
  return r[r.length - 1];
}

/** The folder and, when it sits inside a git repo, every parent up to the repo root. */
function projectRoots(dir: string): string[] {
  const out = [dir];
  let d = dir;
  for (let i = 0; i < 12; i++) {
    if (fs.existsSync(path.join(d, '.git'))) return out;
    const up = path.dirname(d);
    if (up === d) break;
    d = up;
    out.push(d);
  }
  return [dir];
}

// ---------- references ----------

const TOKEN = /[A-Za-z0-9][\w.-]*(?::[A-Za-z0-9][\w.-]*)?/.source;
const REF_RES = [
  new RegExp('`/?(' + TOKEN + ')`', 'g'),
  new RegExp('(?<![\\w.~/-])/(' + TOKEN + ')(?![\\w/-])', 'g'),
  new RegExp('(?<![\\w./-])([A-Za-z0-9][\\w.-]*:[A-Za-z0-9][\\w.-]*)(?![\\w:/-])', 'g'),
];

interface RefIndex { byQualified: Map<string, SkillDef>; byName: Map<string, SkillDef[]> }
function refIndex(all: SkillDef[]): RefIndex {
  const byQualified = new Map<string, SkillDef>();
  const byName = new Map<string, SkillDef[]>();
  for (const s of all) {
    if (s.qualified.includes(':')) byQualified.set(s.qualified, s);
    const l = byName.get(s.name);
    if (l) l.push(s); else byName.set(s.name, [s]);
  }
  return { byQualified, byName };
}

/** Every name-like mention a text makes in one of the explicit forms. */
function refTokens(text: string): string[] {
  const tokens = new Set<string>();
  for (const re of REF_RES) for (const m of text.matchAll(re)) tokens.add(m[1].replace(/[.]+$/, ''));
  return [...tokens];
}

function resolveRefs(tokens: string[], self: SkillDef, idx: RefIndex): { ids: string[]; unresolved: string[] } {
  const ids = new Set<string>();
  const unresolved = new Set<string>();
  for (const tok of tokens) {
    if (tok.includes(':')) {
      const s = idx.byQualified.get(tok);
      if (s && s.id !== self.id) ids.add(s.id);
      continue;
    }
    // claude.ai skills have generic names (docs, pdf); outside their own group only `anthropic-skills:x` counts.
    const cands = (idx.byName.get(tok) ?? []).filter((s) => s.id !== self.id && (s.source.kind !== 'synced' || self.source.kind === 'synced'));
    if (!cands.length) continue;
    if (tok === self.name && !cands.some((c) => c.source.group === self.source.group)) {
      // The skill talking about itself (`docx` in docx); another skill of the same name elsewhere is not meant.
      continue;
    }
    const pick = cands.filter((c) => c.source.group === self.source.group);
    const ownPick = cands.filter((c) => c.source.kind === 'own');
    const hit = pick.length === 1 ? pick[0] : pick.length ? null : ownPick.length === 1 ? ownPick[0] : ownPick.length ? null : cands.length === 1 ? cands[0] : null;
    if (hit) ids.add(hit.id);
    else unresolved.add(tok);
  }
  return { ids: [...ids].sort(), unresolved: [...unresolved].sort() };
}

/** Skills a text mentions explicitly: `name` or `plugin:name` in backticks, /name or /plugin:name, plugin:name. */
export function findRefs(text: string, self: SkillDef, all: SkillDef[]): { ids: string[]; unresolved: string[] } {
  return resolveRefs(refTokens(text), self, refIndex(all));
}

// ---------- the scan ----------

interface InstallRec { scope?: string; projectPath?: string; installPath?: string; lastUpdated?: string; installedAt?: string }

function projectEnabled(projectPath: string | undefined, key: string): boolean {
  if (!projectPath) return false;
  for (const f of ['settings.json', 'settings.local.json']) {
    const t = readText(path.join(projectPath, '.claude', f));
    if (!t) continue;
    try {
      if (JSON.parse(t)?.enabledPlugins?.[key] === true) return true;
    } catch { /* not JSON */ }
  }
  return false;
}

export function scanSkills(env: SkillScanEnv): SkillDef[] {
  const out: SkillDef[] = [];
  const tokens = new Map<string, string[]>();
  const add = (d: SkillDef, f: Folder) => {
    out.push(d);
    tokens.set(d.id, f.tokens);
  };

  // Own skills.
  const ownDir = path.join(env.claudeDir, 'skills');
  for (const name of subdirs(ownDir)) {
    if (name === 'synced') continue;
    const dir = path.join(ownDir, name);
    const f = readFolder(dir);
    if (f) add(def(`own:${name}`, name, name, { kind: 'own', group: 'own', label: 'own' }, dir, f), f);
  }

  // Skills synced from claude.ai: skills/synced/<bucket>/<name>; the newest copy of a name wins.
  const synced = new Map<string, { dir: string; f: Folder }>();
  const syncedDir = path.join(ownDir, 'synced');
  for (const bucket of subdirs(syncedDir)) {
    for (const name of subdirs(path.join(syncedDir, bucket))) {
      const dir = path.join(syncedDir, bucket, name);
      const f = readFolder(dir);
      const prev = synced.get(name);
      if (f && (!prev || f.mtime > prev.f.mtime)) synced.set(name, { dir, f });
    }
  }
  for (const [name, { dir, f }] of [...synced].sort((a, b) => a[0].localeCompare(b[0]))) {
    add(def(`synced:${name}`, name, `anthropic-skills:${name}`, { kind: 'synced', group: 'synced', label: 'claude.ai' }, dir, f), f);
  }

  // Plugin skills: only the recorded install paths, never other version folders in the cache.
  let installed: Record<string, InstallRec[]> = {};
  try {
    const j = JSON.parse(readText(path.join(env.claudeDir, 'plugins', 'installed_plugins.json')) ?? '{}');
    installed = j?.plugins && typeof j.plugins === 'object' ? j.plugins : {};
  } catch { /* none */ }
  for (const key of Object.keys(installed).sort()) {
    const recs = (Array.isArray(installed[key]) ? installed[key] : []).filter((r) => r && typeof r.installPath === 'string');
    if (!recs.length) continue;
    const at = key.lastIndexOf('@');
    const plugin = at > 0 ? key.slice(0, at) : key;
    const marketplace = at > 0 ? key.slice(at + 1) : '';
    const time = (r: InstallRec) => Date.parse(r.lastUpdated ?? r.installedAt ?? '') || 0;
    const primary = recs.find((r) => r.scope === 'user') ?? [...recs].sort((a, b) => time(b) - time(a))[0];
    const enabled = env.userEnabledPlugins[key] === true || recs.some((r) => r.scope !== 'user' && projectEnabled(r.projectPath, key));
    const installs = recs.map((r) => (r.projectPath ? { scope: r.scope ?? 'user', projectPath: r.projectPath } : { scope: r.scope ?? 'user' }));
    const skillsDir = path.join(primary.installPath!, 'skills');
    for (const name of subdirs(skillsDir)) {
      const dir = path.join(skillsDir, name);
      const f = readFolder(dir);
      if (!f) continue;
      const source: SkillSource = { kind: 'plugin', group: `plugin:${plugin}`, label: plugin, plugin, marketplace, enabled, installs };
      add(def(`plugin:${key}:${name}`, name, `${plugin}:${name}`, source, dir, f), f);
    }
  }

  // Project skills, merged per repo family and name.
  const claudeReal = (() => { try { return fs.realpathSync(env.claudeDir); } catch { return env.claudeDir; } })();
  const roots = new Set<string>();
  for (const d of env.projectDirs) {
    if (!d || !isDir(d)) continue;
    for (const r of projectRoots(d)) roots.add(r);
  }
  const groups = new Map<string, { family: string; name: string; copies: { dir: string; project: string; f: Folder }[] }>();
  for (const root of [...roots].sort()) {
    const base = path.join(root, '.claude');
    let real = base;
    try { real = fs.realpathSync(base); } catch { continue; }
    if (real === claudeReal) continue;
    const skillsDir = path.join(base, 'skills');
    const names = subdirs(skillsDir);
    if (!names.length) continue;
    const family = familyOf(gitRootOf(root));
    for (const name of names) {
      const dir = path.join(skillsDir, name);
      const f = readFolder(dir);
      if (!f) continue;
      const k = `${family}\u0001${name}`;
      let g = groups.get(k);
      if (!g) groups.set(k, (g = { family, name, copies: [] }));
      if (!g.copies.some((c) => c.dir === dir)) g.copies.push({ dir, project: path.basename(root), f });
    }
  }
  for (const g of [...groups.values()].sort((a, b) => (a.family + a.name).localeCompare(b.family + b.name))) {
    const primary = [...g.copies].sort((a, b) => b.f.mtime - a.f.mtime)[0];
    const label = g.family.split('/').pop() || g.family;
    const source: SkillSource = {
      kind: 'project', group: `project:${g.family}`, label, family: g.family,
      projects: [...new Set(g.copies.map((c) => c.project))],
    };
    const d = def(`project:${g.family}:${g.name}`, g.name, g.name, source, primary.dir, primary.f);
    if (g.copies.length > 1) {
      d.copies = g.copies.map((c) => ({ dir: c.dir, project: c.project }));
      d.variants = new Set(g.copies.map((c) => c.f.hash)).size;
    }
    add(d, primary.f);
  }

  // References and duplicates need the whole list.
  const idx = refIndex(out);
  for (const s of out) {
    const r = resolveRefs(tokens.get(s.id) ?? [], s, idx);
    s.refsOut = r.ids;
    if (r.unresolved.length) s.unresolvedRefs = r.unresolved;
    const same = idx.byName.get(s.name)!.filter((o) => o.id !== s.id).map((o) => o.id);
    if (same.length) s.duplicateOf = same;
  }
  return out;
}

// ---------- the server's inventory ----------

let memo: { at: number; key: string; v: SkillDef[] } | null = null;
const TTL_MS = 30_000;

/** Folders of main sessions that still exist. */
export function projectDirsOf(store: Store): string[] {
  const dirs = new Set<string>();
  for (const s of store.files.values()) if (!s.agentId && s.cwd) dirs.add(s.cwd);
  return [...dirs].filter(isDir);
}

/** Every skill on disk, rescanned at most every 30 s (unchanged SKILL.md files are not re-read). */
export function skillInventory(store: Store, now = Date.now()): SkillDef[] {
  const key = String(store.files.size);
  if (memo && memo.key === key && now - memo.at < TTL_MS) return memo.v;
  const v = scanSkills({ claudeDir: CLAUDE_DIR, projectDirs: projectDirsOf(store), userEnabledPlugins: readSettings().enabledPlugins });
  memo = { at: now, key, v };
  return v;
}

/** The last inventory, however old, so a keystroke in the search never waits for the disk; scanned only if there is none. */
export const knownSkills = (store: Store): SkillDef[] => memo?.v ?? skillInventory(store);
