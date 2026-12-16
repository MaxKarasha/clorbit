// Processes started by Claude Code sessions: dev servers, watchers, wait loops (ported from `cdp procs`).
//
// Where they come from:
// - a live session: the direct children of its `claude` process that its Bash tool created (Claude Code wraps every
//   command in `zsh -c source …/shell-snapshots/snapshot-… eval '<command>'`), with all their descendants;
// - a closed session: the process was orphaned (its parent became PID 1). Such a process is listed when it is that
//   Bash wrapper or its working folder lies in a project folder known from the transcripts.
//
// The OS cannot say which session started an orphan, so every scan remembers "pid + start time → session" in
// ~/.clorbit/procs-seen.json; a background scan keeps that memory fresh even when nobody has the page open.
//
// Clorbit never stops anything on its own. A stop happens only for POST /api/procs/stop, which the web sends after
// the user confirmed it; the server re-scans and stops only a group of the same list whose root has the same pid
// and start time. Commands run with execFile and argument arrays (never a shell).
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ProcGroup, ProcNode, ProcsCount, ProcsReport, ProcState, ProcStopResult } from '../shared/api';
import type { Lang } from './i18n';

export const WRAPPER_MARK = '/shell-snapshots/snapshot-';
/** A short command of a live session (git status, a test run) is not a forgotten process. */
export const MIN_AGE_ACTIVE_MS = 10_000;
const STOP_GRACE_MS = 3_000;
const SCAN_TTL_MS = 2_000;
export const BACKGROUND_SCAN_MS = 30_000;

export interface Proc { pid: number; ppid: number; uid: number; rssKb: number; cpu: number; start: number; command: string }
export interface SessionRef { id: string; title: string | null; project: string | null }
/** A live Claude Code process and its session. */
export interface LiveClaude extends SessionRef { pid: number }
export type Runner = (cmd: string, args: string[]) => Promise<string>;

const MONTHS: Record<string, number> = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
const PS_LINE = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+([\d.,]+)\s+\w{3}\s+(\w{3})\s+(\d{1,2})\s+(\d{1,2}):(\d{2}):(\d{2})\s+(\d{4})\s+(.*)$/;

/** `ps -axo pid=,ppid=,uid=,rss=,%cpu=,lstart=,command=` (C locale) → processes by pid. */
export function parsePs(out: string): Map<number, Proc> {
  const table = new Map<number, Proc>();
  for (const line of out.split('\n')) {
    const m = PS_LINE.exec(line);
    if (!m) continue;
    const mon = MONTHS[m[6]];
    const start = mon == null ? Date.now() : new Date(Number(m[11]), mon, Number(m[7]), Number(m[8]), Number(m[9]), Number(m[10])).getTime();
    const cpu = Number(m[5].replace(',', '.'));
    table.set(Number(m[1]), {
      pid: Number(m[1]), ppid: Number(m[2]), uid: Number(m[3]), rssKb: Number(m[4]) || 0,
      cpu: Number.isFinite(cpu) ? cpu : 0, start, command: m[12].trim(),
    });
  }
  return table;
}

/** `lsof -F pn` output → pid → values of its `n` lines. */
export function parseLsof(out: string): Map<number, string[]> {
  const res = new Map<number, string[]>();
  let pid: number | null = null;
  for (const line of out.split('\n')) {
    if (line.startsWith('p') && /^p\d+$/.test(line)) pid = Number(line.slice(1));
    else if (line.startsWith('n') && pid != null) {
      const list = res.get(pid) ?? [];
      list.push(line.slice(1));
      res.set(pid, list);
    }
  }
  return res;
}

export function portsOf(lsofListen: string): Map<number, number[]> {
  const res = new Map<number, number[]>();
  for (const [pid, names] of parseLsof(lsofListen)) {
    const ports = new Set<number>();
    for (const n of names) {
      const port = Number(n.slice(n.lastIndexOf(':') + 1));
      if (Number.isInteger(port) && port > 0) ports.add(port);
    }
    if (ports.size) res.set(pid, [...ports].sort((a, b) => a - b));
  }
  return res;
}

const exeOf = (cmd: string) => cmd.split(' ', 1)[0];

export function isClaude(cmd: string): boolean {
  const exe = exeOf(cmd);
  return path.basename(exe) === 'claude' || exe.includes('/claude/versions/');
}

/** A human name: for Claude Code's Bash wrapper the command inside `eval`, else the command without the binary's path. */
export function labelOf(cmd: string): string {
  if (cmd.includes(WRAPPER_MARK)) {
    const m = /eval '([\s\S]*?)' < \/dev\/null/.exec(cmd);
    if (!m) return 'bash (Claude)';
    let text = m[1].replaceAll(`'"'"'`, "'").replaceAll('\\012', '; ').replaceAll('\n', '; ').trim();
    text = text.replace(/^cd\s+("[^"]*"|'[^']*'|\S+)\s*(&&|;)\s*/, '');
    return text.replace(/\s+/g, ' ').trim() || 'bash';
  }
  const sp = cmd.indexOf(' ');
  return sp < 0 ? path.basename(cmd) : `${path.basename(cmd.slice(0, sp))}${cmd.slice(sp)}`.trim();
}

const SHELLS = new Set(['zsh', 'bash', 'sh', 'fish', 'dash', '-zsh', '-bash']);
const RUNTIMES: Record<string, string> = {
  node: 'Node.js', npm: 'Node.js', npx: 'Node.js', pnpm: 'Node.js', yarn: 'Node.js', bun: 'Bun', deno: 'Deno',
  ruby: 'Ruby', rails: 'Ruby', java: 'Java', php: 'PHP', dotnet: 'dotnet', go: 'Go', cargo: 'Rust', perl: 'Perl',
  docker: 'Docker', uv: 'Python', uvicorn: 'Python', gunicorn: 'Python', flask: 'Python',
};
const KNOWN: Record<string, string> = {
  adb: 'Android · adb', 'dns-sd': 'Bonjour · dns-sd', 'redis-server': 'Redis', postgres: 'PostgreSQL', mongod: 'MongoDB',
  mysqld: 'MySQL', ngrok: 'ngrok', cloudflared: 'Cloudflare Tunnel', caddy: 'Caddy', nginx: 'nginx', ollama: 'Ollama',
  watchman: 'watchman', esbuild: 'esbuild', hugo: 'Hugo', flutter: 'Flutter', dart: 'Dart', emulator: 'Android emulator',
  'qemu-system-aarch64': 'Android emulator', xcodebuild: 'Xcode build', simctl: 'iOS Simulator', ssh: 'ssh', caffeinate: 'caffeinate',
};
/** Orphans that host other people's work (terminal multiplexers, remote shells): never a group of their own. */
const HOSTS = new Set(['tmux', 'screen', 'zellij', 'abduco', 'dtach', 'mosh-server', 'sshd', 'login', 'launchd', 'systemd']);
const SUBCOMMANDS = new Set(['dev', 'start', 'serve', 'server', 'preview', 'watch', 'test', 'build', 'run', 'runserver', 'up']);

/** `(python3.10)` is how ps shows a process whose arguments are gone. */
const exeName = (cmd: string) => path.basename(exeOf(cmd)).replace(/^\(|\)$/g, '');

function runtimeOf(exe: string): string | null {
  if (RUNTIMES[exe]) return RUNTIMES[exe];
  if (/^python[\d.]*$/i.test(exe)) return 'Python';
  if (SHELLS.has(exe)) return 'shell';
  return null;
}

function subAfter(rest: string): string {
  const next = rest.trim().split(/\s+/)[0];
  return next && SUBCOMMANDS.has(next) ? ` ${next}` : '';
}

/** What an interpreter runs: a package from node_modules, a Python module, a script name, plus a subcommand. */
export function scriptTool(args: string[]): string | null {
  // Paths may hold spaces ("0. Pet-projects"), so packages and scripts are searched in the whole line, not by word.
  const line = args.join(' ');
  let m = /node_modules\/(?:\.bin\/)?((?:@[^/\s]+\/)?[^/\s]+)/.exec(line);
  if (m) {
    const rest = line.slice(m.index + m[0].length);
    const sp = rest.indexOf(' ');
    return m[1] + (sp >= 0 ? subAfter(rest.slice(sp + 1)) : '');
  }
  m = /([^/\s]+\.(?:m?js|cjs|ts|mts|py|rb|php|pl))(?=\s|$)/.exec(line);
  if (m) {
    const rest = line.slice(m.index + m[0].length);
    if (m[1] === 'manage.py') {
      const sub = rest.trim().split(/\s+/)[0];
      return `Django${sub ? ` ${sub}` : ''}`;
    }
    return m[1] + subAfter(rest);
  }
  let i = 0;
  while (i < args.length && args[i].startsWith('-')) {
    if (args[i] === '-m' && i + 1 < args.length) {
      const sub = args[i + 2] && SUBCOMMANDS.has(args[i + 2]) ? ` ${args[i + 2]}` : '';
      return args[i + 1] + sub;
    }
    i++;
  }
  if (i >= args.length) return null;
  const name = path.basename(args[i]);
  const sub = args[i + 1] && SUBCOMMANDS.has(args[i + 1]) ? ` ${args[i + 1]}` : '';
  return (name + sub).trim() || null;
}

/** The kind of one process, without its tree. */
export function procWhat(cmd: string): string {
  const exe = exeName(cmd);
  if (KNOWN[exe]) return KNOWN[exe];
  const rt = runtimeOf(exe);
  const args = cmd.split(/\s+/).slice(1);
  if (['uvicorn', 'gunicorn', 'flask', 'rails'].includes(exe)) return `${rt} · ${exe}`;
  if (rt && ['Node.js', 'Python', 'Ruby', 'Bun', 'Deno', 'PHP', 'Perl'].includes(rt) && !['npm', 'pnpm', 'yarn', 'npx'].includes(exe)) {
    const tool = scriptTool(args);
    return tool ? `${rt} · ${tool}` : rt;
  }
  if (['npm', 'pnpm', 'yarn', 'npx', 'uv', 'cargo', 'go', 'dotnet', 'docker'].includes(exe)) {
    const sub = args.slice(0, 2).filter((a) => !a.startsWith('-')).join(' ');
    return `${rt} · ${exe} ${sub}`.trim();
  }
  return rt ?? exe;
}

function shortName(cmd: string): string {
  const exe = exeName(cmd);
  if (['node', 'bun', 'deno'].includes(exe) || runtimeOf(exe) === 'Python') {
    const tool = scriptTool(cmd.split(/\s+/).slice(1));
    return tool ? `${exe} (${tool})` : exe;
  }
  return exe;
}

function waitTarget(text: string): string | null {
  const m = /\[\s+!?\s*-[fsed]\s+("[^"]+"|'[^']+'|\S+)\s*\]/.exec(text);
  return m ? path.basename(m[1].replace(/^['"]|['"]$/g, '').replace(/\/$/, '')) : null;
}

const LOOP_TEXT: Record<Lang, { waits: (x: string) => string; loop: string }> = {
  en: { waits: (x) => `shell · waits for ${x}`, loop: 'shell · loop' },
  uk: { waits: (x) => `shell · чекає на ${x}`, loop: 'shell · цикл' },
};

/** What a group is, its tree and the command of its main process. */
export function describeGroup(order: [number, number][], table: Map<number, Proc>, ports: Map<number, number[]>, label: string, lang: Lang):
  { what: string; tree: ProcNode[]; mainCommand: string } {
  const pids = order.map(([p]) => p);
  const tree = order.map(([pid, depth]) => ({ pid, depth, name: shortName(table.get(pid)!.command) }));
  const first = label.split(' ', 1)[0];
  if (['while', 'until', 'for'].includes(first)) {
    const target = waitTarget(label);
    return { what: target ? LOOP_TEXT[lang].waits(target) : LOOP_TEXT[lang].loop, tree, mainCommand: table.get(pids[0])!.command };
  }
  const listening = pids.filter((p) => ports.get(p)?.length);
  const real = pids.filter((p) => !SHELLS.has(exeName(table.get(p)!.command)));
  const pool = listening.length ? listening : real.length ? real : pids;
  const main = pool[pool.length - 1];
  let what = procWhat(table.get(main)!.command);
  // npm run dev → node vite: both the engine and the script it was started from.
  const runner = pids.map((p) => table.get(p)!.command)
    .find((c, i) => pids[i] !== main && ['npm', 'pnpm', 'yarn', 'bun'].includes(exeName(c)) && ` ${c} `.includes(' run '));
  if (runner) what += ` (run ${runner.split(' run ')[1].trim().split(/\s+/)[0]})`;
  return { what, tree, mainCommand: table.get(main)!.command };
}

/** The deepest known project folder that holds `cwd`. */
export function projectFor(cwd: string | null, projects: Map<string, string>): { path: string; name: string } | null {
  if (!cwd) return null;
  let best: { path: string; name: string } | null = null;
  for (const [p, name] of projects) {
    if (cwd === p || cwd.startsWith(p.endsWith('/') ? p : `${p}/`)) {
      if (!best || p.length > best.path.length) best = { path: p, name };
    }
  }
  return best;
}

export function whereOf(cwd: string | null, proj: { path: string; name: string } | null, home = os.homedir()): string {
  if (!cwd) return '—';
  if (!proj) return cwd.startsWith(`${home}/`) ? `~${cwd.slice(home.length)}` : cwd;
  const rel = cwd === proj.path ? [] : cwd.slice(proj.path.length).split('/').filter(Boolean);
  const wi = rel.findIndex((x) => x === 'worktrees' || x === '.worktrees');
  if (wi >= 0) {
    // .claude/worktrees/agent-…, .worktrees/feature-x
    const before = rel.slice(0, wi).filter((x) => x !== '.claude');
    const base = proj.name + (before.length ? `/${before.join('/')}` : '');
    return `${base} ⑂ ${(rel[wi + 1] ?? 'worktrees').slice(0, 14)}`;
  }
  if (!rel.length) return proj.name;
  return `${proj.name}/${rel.length > 2 ? '…/' : ''}${rel.slice(-2).join('/')}`;
}

export function isSystem(cmd: string, home = os.homedir()): boolean {
  const exe = exeOf(cmd);
  if (exe.startsWith('/Library/') && !exe.startsWith('/Library/Frameworks/')) return true; // python.org lives in Frameworks
  return ['/System/', '/usr/libexec/', '/usr/sbin/', '/sbin/', '/Applications/'].some((p) => exe.startsWith(p))
    || exe.includes('.app/Contents/') || exe.startsWith(`${home}/Library/`);
}

export function children(table: Map<number, Proc>): Map<number, number[]> {
  const kids = new Map<number, number[]>();
  for (const p of table.values()) {
    const list = kids.get(p.ppid) ?? [];
    list.push(p.pid);
    kids.set(p.ppid, list);
  }
  return kids;
}

/** (pid, depth) in tree order: a parent, then its children. */
export function preorder(kids: Map<number, number[]>, root: number): [number, number][] {
  const out: [number, number][] = [];
  const seen = new Set<number>();
  const stack: [number, number][] = [[root, 0]];
  while (stack.length) {
    const [pid, depth] = stack.pop()!;
    if (seen.has(pid)) continue;
    seen.add(pid);
    out.push([pid, depth]);
    const cs = [...(kids.get(pid) ?? [])].sort((a, b) => b - a);
    for (const c of cs) stack.push([c, depth + 1]);
  }
  return out;
}

function ancestors(table: Map<number, Proc>, pid: number): Set<number> {
  const out = new Set([pid]);
  let cur = table.get(pid);
  while (cur && cur.ppid > 0 && !out.has(cur.ppid)) {
    out.add(cur.ppid);
    cur = table.get(cur.ppid);
  }
  return out;
}

/** Clorbit's own processes: its ancestors and its descendants are never listed or stopped. */
export function ownPids(table: Map<number, Proc>, self: number): Set<number> {
  const out = ancestors(table, self);
  for (const [p] of preorder(children(table), self)) out.add(p);
  return out;
}

export const seenKey = (p: Pick<Proc, 'pid' | 'start'>) => `${p.pid}:${Math.round(p.start / 1000)}`;

export interface BuildInput {
  table: Map<number, Proc>;
  uid: number;
  self: number;
  live: LiveClaude[];
  projects: Map<string, string>;
  cwds: Map<number, string>;
  ports: Map<number, number[]>;
  seen: Map<string, SessionRef>;
  now: number;
  lang: Lang;
  home?: string;
}

/** Candidate roots: Bash wrappers under live `claude` processes, and orphans worth a look. */
export function candidateRoots(table: Map<number, Proc>, uid: number, self: number, live: LiveClaude[]):
  { roots: { pid: number; ref: SessionRef | null }[]; orphans: number[] } {
  const kids = children(table);
  const mine = ownPids(table, self);
  const byPid = new Map<number, SessionRef | null>(live.map((l) => [l.pid, { id: l.id, title: l.title, project: l.project }]));
  // Claude processes without a pid file (older versions): still a parent of Bash wrappers.
  for (const p of table.values()) {
    if (p.uid === uid && isClaude(p.command) && !byPid.has(p.pid) && !p.command.includes('--chrome-native-host')) byPid.set(p.pid, null);
  }
  const roots: { pid: number; ref: SessionRef | null }[] = [];
  for (const [cpid, ref] of byPid) {
    if (!table.has(cpid)) continue;
    for (const c of kids.get(cpid) ?? []) {
      const cp = table.get(c);
      if (cp && cp.command.includes(WRAPPER_MARK) && !mine.has(c)) roots.push({ pid: c, ref: ref ?? { id: '', title: null, project: null } });
    }
  }
  const orphans = [...table.values()]
    .filter((p) => p.ppid === 1 && p.uid === uid && !mine.has(p.pid) && !byPid.has(p.pid) && !isClaude(p.command)
      && !isSystem(p.command) && !HOSTS.has(exeName(p.command)))
    .map((p) => p.pid);
  return { roots, orphans };
}

/** The process groups for the given system state (pure; `seen` is updated in place). */
export function buildGroups(inp: BuildInput): ProcGroup[] {
  const { table, ports, cwds, projects, seen, now, lang } = inp;
  const kids = children(table);
  const mine = ownPids(table, inp.self);
  const { roots, orphans } = candidateRoots(table, inp.uid, inp.self, inp.live);
  const liveIds = new Map(inp.live.map((l) => [l.id, l]));
  for (const o of orphans) {
    const p = table.get(o)!;
    if (p.command.includes(WRAPPER_MARK) || projectFor(cwds.get(o) ?? null, projects)) roots.push({ pid: o, ref: null });
  }
  const groups: ProcGroup[] = [];
  const livePids = new Set(inp.live.map((l) => l.pid));
  for (const { pid: root, ref: liveRef } of roots) {
    const full = preorder(kids, root).filter(([p]) => table.has(p));
    // A tree that holds a Claude Code session (tmux started in a project, a nested `claude -p`) is never a group:
    // stopping it would take the session down.
    if (full.some(([p]) => livePids.has(p) || isClaude(table.get(p)!.command))) continue;
    const order = full;
    const pids = full.map(([p]) => p);
    if (!pids.length || pids.some((p) => mine.has(p))) continue;
    const rp = table.get(root)!;
    if (liveRef && now - rp.start < MIN_AGE_ACTIVE_MS) continue;
    let state: ProcState;
    let ref: SessionRef | null = liveRef && liveRef.id ? liveRef : null;
    if (liveRef) {
      state = 'active';
      if (ref) for (const p of pids) seen.set(seenKey(table.get(p)!), ref);
    } else {
      const hit = pids.map((p) => seen.get(seenKey(table.get(p)!))).find(Boolean) ?? null;
      if (hit) {
        const l = liveIds.get(hit.id);
        ref = l ? { id: l.id, title: l.title, project: l.project } : hit;
        state = l ? 'detached' : 'closed';
      } else state = 'unknown';
    }
    const cwd = cwds.get(root) ?? null;
    const proj = projectFor(cwd, projects);
    let label = labelOf(rp.command);
    const d = describeGroup(order, table, ports, label, lang);
    if (label === 'bash (Claude)' && d.mainCommand !== rp.command) label = labelOf(d.mainCommand);
    groups.push({
      pid: root, start: rp.start, label, what: d.what, mainCommand: d.mainCommand, tree: d.tree, pids, cwd,
      where: whereOf(cwd, proj, inp.home), project: ref?.project || proj?.name || null, state,
      session: ref ? { id: ref.id, title: ref.title, project: ref.project } : null,
      ports: [...new Set(pids.flatMap((p) => ports.get(p) ?? []))].sort((a, b) => a - b),
      rssMb: Math.round(pids.reduce((s, p) => s + table.get(p)!.rssKb, 0) / 102.4) / 10,
      cpu: Math.round(pids.reduce((s, p) => s + table.get(p)!.cpu, 0) * 10) / 10,
    });
  }
  // Orphans first (that is what one comes here to clean up), then the oldest.
  const orphaned = (g: ProcGroup) => g.state === 'closed' || g.state === 'unknown';
  return groups.sort((a, b) => Number(orphaned(b)) - Number(orphaned(a)) || a.start - b.start);
}

export const countOf = (groups: ProcGroup[]): ProcsCount =>
  ({ total: groups.length, orphaned: groups.filter((g) => g.state === 'closed' || g.state === 'unknown').length });

const PS_ENV = { ...process.env, LC_ALL: 'C', LANG: 'C' };

export const execRunner: Runner = (cmd, args) => new Promise((resolve) => {
  execFile(cmd, args, { env: PS_ENV, timeout: 10_000, maxBuffer: 32 * 1024 * 1024 }, (_err, stdout) => resolve(String(stdout ?? '')));
});

export interface Signaller {
  kill(pid: number, sig: NodeJS.Signals): void;
  alive(pid: number): boolean;
}

const systemSignals: Signaller = {
  kill: (pid, sig) => { try { process.kill(pid, sig); } catch { /* already gone or not ours */ } },
  alive: (pid) => { try { process.kill(pid, 0); return true; } catch (e: any) { return e?.code === 'EPERM'; } },
};

export interface ProcsOptions {
  dataDir: string;
  /** Live Claude Code processes with their sessions. */
  live: () => LiveClaude[];
  /** Project folders known from the transcripts → display name. */
  projects: () => Map<string, string>;
  run?: Runner;
  signals?: Signaller;
  platform?: NodeJS.Platform;
  self?: number;
  uid?: number;
  graceMs?: number;
  log?: (msg: string) => void;
}

interface Raw { at: number; lang: Lang; groups: ProcGroup[]; table: Map<number, Proc> }

export class ProcsScanner {
  private seen = new Map<string, SessionRef>();
  private seenDirty = false;
  private last: Raw | null = null;
  private count: ProcsCount | null = null;
  private timer: NodeJS.Timeout | null = null;
  private inflight: Promise<Raw> | null = null;
  private readonly run: Runner;
  private readonly signals: Signaller;
  private readonly platform: NodeJS.Platform;
  private readonly self: number;
  private readonly uid: number;
  private readonly seenFile: string;

  constructor(private opts: ProcsOptions) {
    this.run = opts.run ?? execRunner;
    this.signals = opts.signals ?? systemSignals;
    this.platform = opts.platform ?? process.platform;
    this.self = opts.self ?? process.pid;
    this.uid = opts.uid ?? (typeof process.getuid === 'function' ? process.getuid() : -1);
    this.seenFile = path.join(opts.dataDir, 'procs-seen.json');
    this.loadSeen();
  }

  get supported(): boolean { return this.platform === 'darwin' || this.platform === 'linux'; }

  /** Counters from the latest scan (for the live snapshot); null before the first one. */
  counts(): ProcsCount | null { return this.supported ? this.count : null; }

  start() {
    if (!this.supported || this.timer) return;
    const tick = () => { this.scanRaw('en', true).catch(() => { /* next tick */ }); };
    tick();
    this.timer = setInterval(tick, BACKGROUND_SCAN_MS);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.saveSeen();
  }

  async report(lang: Lang): Promise<ProcsReport> {
    if (!this.supported) return { scannedAt: Date.now(), supported: false, groups: [] };
    const raw = await this.scanRaw(lang);
    return { scannedAt: raw.at, supported: true, groups: raw.groups };
  }

  /** Stops a group the user confirmed: children first with SIGTERM, then SIGKILL for whatever survived the grace period. */
  async stopGroup(pid: number, start: number, confirmed: number[]): Promise<ProcStopResult> {
    if (!this.supported) return { ok: false, stopped: 0, survivors: [], error: 'unsupported' };
    // A scan of its own, never one already in flight: the list must be as of now.
    const raw = await this.doScan('en');
    const g = raw.groups.find((x) => x.pid === pid);
    if (!g) return { ok: false, stopped: 0, survivors: [], error: raw.table.has(pid) ? 'not-listed' : 'gone' };
    // The pid may belong to another process by now: the start time must match too.
    if (Math.abs(g.start - start) > 2_000) return { ok: false, stopped: 0, survivors: [], error: 'gone' };
    // Only what the user saw in the confirmation: a child born since then is not part of the decision.
    const ok = new Set(confirmed);
    const targets = g.pids.filter((p) => ok.has(p));
    if (!targets.length) return { ok: false, stopped: 0, survivors: [], error: 'gone' };
    const identity = new Map(targets.map((p) => [p, seenKey(raw.table.get(p)!)]));
    this.opts.log?.(`[clorbit] stopping process group ${g.pid} (${g.label.slice(0, 80)}) at the user's request: ${targets.join(', ')}`);
    // Children first, so npm has no time to restart node.
    for (const p of [...targets].reverse()) this.signals.kill(p, 'SIGTERM');
    const grace = this.opts.graceMs ?? STOP_GRACE_MS;
    const until = Date.now() + grace;
    while (Date.now() < until && targets.some((p) => this.signals.alive(p))) await sleep(100);
    // SIGKILL only to the very processes signalled before: a pid freed during the grace period may be reused.
    const now = parsePs(await this.run('ps', ['-axo', 'pid=,ppid=,uid=,rss=,%cpu=,lstart=,command=']));
    const same = (p: number) => { const q = now.get(p); return !!q && seenKey(q) === identity.get(p); };
    const left = targets.filter((p) => this.signals.alive(p) && same(p));
    for (const p of left) this.signals.kill(p, 'SIGKILL');
    if (left.length) await sleep(Math.min(300, grace));
    const survivors = left.filter((p) => this.signals.alive(p) && same(p));
    this.last = null;
    this.scanRaw('en', true).catch(() => { /* counters refresh on the next tick */ });
    return survivors.length ? { ok: false, stopped: targets.length, survivors, error: 'failed' } : { ok: true, stopped: targets.length, survivors };
  }

  private scanRaw(lang: Lang, fresh = false): Promise<Raw> {
    const last = this.last;
    if (!fresh && last && last.lang === lang && Date.now() - last.at < SCAN_TTL_MS) return Promise.resolve(last);
    if (this.inflight) return this.inflight.then((r) => (r.lang === lang ? r : this.scanRaw(lang, fresh)));
    this.inflight = this.doScan(lang).finally(() => { this.inflight = null; });
    return this.inflight;
  }

  private async doScan(lang: Lang): Promise<Raw> {
    const table = parsePs(await this.run('ps', ['-axo', 'pid=,ppid=,uid=,rss=,%cpu=,lstart=,command=']));
    const live = this.opts.live();
    const projects = this.opts.projects();
    const { roots, orphans } = candidateRoots(table, this.uid, this.self, live);
    const [cwds, ports] = await Promise.all([
      this.cwdsOf([...roots.map((r) => r.pid), ...orphans]),
      this.run('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-Fpn']).then(portsOf),
    ]);
    const before = this.seen.size;
    const groups = buildGroups({ table, uid: this.uid, self: this.self, live, projects, cwds, ports, seen: this.seen, now: Date.now(), lang });
    // Forget processes that are gone.
    const alive = new Set([...table.values()].map(seenKey));
    for (const k of [...this.seen.keys()]) if (!alive.has(k)) { this.seen.delete(k); this.seenDirty = true; }
    if (this.seen.size !== before) this.seenDirty = true;
    this.saveSeen();
    const raw: Raw = { at: Date.now(), lang, groups, table };
    this.last = raw;
    this.count = countOf(groups);
    return raw;
  }

  private async cwdsOf(pids: number[]): Promise<Map<number, string>> {
    const res = new Map<number, string>();
    if (!pids.length) return res;
    if (this.platform === 'linux') {
      for (const p of pids) { try { res.set(p, fs.readlinkSync(`/proc/${p}/cwd`)); } catch { /* gone or not ours */ } }
      return res;
    }
    for (const [pid, names] of parseLsof(await this.run('lsof', ['-a', '-d', 'cwd', '-Fpn', '-p', pids.join(',')]))) {
      if (names[0]) res.set(pid, names[0]);
    }
    return res;
  }

  private loadSeen() {
    try {
      const j = JSON.parse(fs.readFileSync(this.seenFile, 'utf8'));
      if (j && typeof j === 'object') {
        for (const [k, v] of Object.entries(j as Record<string, any>)) {
          if (/^\d+:\d+$/.test(k) && v && typeof v.id === 'string') this.seen.set(k, { id: v.id, title: v.title ?? null, project: v.project ?? null });
        }
      }
    } catch { /* first run */ }
  }

  private saveSeen() {
    if (!this.seenDirty) return;
    this.seenDirty = false;
    try {
      fs.mkdirSync(path.dirname(this.seenFile), { recursive: true });
      const tmp = `${this.seenFile}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(this.seen)));
      fs.renameSync(tmp, this.seenFile);
    } catch { /* memory only */ }
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
