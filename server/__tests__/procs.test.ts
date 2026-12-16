// Processes started by sessions: parsing ps/lsof, naming, grouping, and the guarded stop.
import { describe, expect, it } from 'vitest';
import {
  buildGroups, describeGroup, labelOf, parseLsof, parsePs, portsOf, preorder, children, ProcsScanner, whereOf,
  type Proc, type Runner, type SessionRef, type Signaller,
} from '../procs';

const NOW = new Date(2026, 11, 16, 12, 0, 0).getTime();
const WRAP = (cmd: string) => `/bin/zsh -c source /Users/me/.claude/shell-snapshots/snapshot-zsh-1.sh && setopt NO_EXTENDED_GLOB && eval '${cmd}' < /dev/null && pwd -P >| /tmp/claude-1-cwd`;
const lstart = (ms: number) => {
  const d = new Date(ms);
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()];
  const p = (n: number) => String(n).padStart(2, '0');
  return `${day} ${mon} ${String(d.getDate()).padStart(2, ' ')} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())} ${d.getFullYear()}`;
};
const psLine = (p: Proc) => `${String(p.pid).padStart(6)} ${String(p.ppid).padStart(6)} ${p.uid} ${p.rssKb} ${p.cpu.toFixed(1)} ${lstart(p.start)} ${p.command}`;
const proc = (pid: number, ppid: number, command: string, ageMin = 30, extra: Partial<Proc> = {}): Proc =>
  ({ pid, ppid, uid: 501, rssKb: 10_240, cpu: 0.5, start: NOW - ageMin * 60_000, command, ...extra });

// A live session (claude 100) ran `npm run dev` (wrapper 200 → npm 201 → node vite 202, listening on 5173),
// a closed session left `python3 -m http.server` (300), an unrelated orphan sits in a project (400),
// and a just-started `git status` (500) must not show.
const TABLE: Proc[] = [
  proc(1, 0, '/sbin/launchd'),
  proc(90, 1, '/Applications/Warp.app/Contents/MacOS/stable'),
  proc(100, 90, '/Users/me/.local/share/claude/versions/2.1.334 --resume'),
  proc(200, 100, WRAP('cd /Users/me/app && npm run dev')),
  proc(201, 200, 'npm run dev'),
  proc(202, 201, '/usr/local/bin/node /Users/me/app/node_modules/.bin/vite dev'),
  proc(300, 1, WRAP('python3 -m http.server 8000')),
  proc(301, 300, '/opt/homebrew/bin/python3 -m http.server 8000'),
  proc(400, 1, '/usr/local/bin/node watcher.mjs'),
  proc(500, 100, WRAP('git status'), 0.05),
  proc(600, 1, '/usr/local/bin/node /Users/me/.clorbit/server.mjs'), // Clorbit itself
];
const table = () => new Map(TABLE.map((p) => [p.pid, p]));
const LIVE = [{ pid: 100, id: 'sess-live-1', title: 'Fix login', project: 'app' }];
const PROJECTS = new Map([['/Users/me/app', 'app'], ['/Users/me/tool', 'tool']]);
const CWDS = new Map([[200, '/Users/me/app'], [300, '/Users/me/tool/site'], [400, '/Users/me/tool'], [600, '/Users/me/app']]);
const PORTS = new Map([[202, [5173]], [301, [8000]]]);

describe('parsing', () => {
  it('ps lines with lstart and commands with spaces', () => {
    const t = parsePs(TABLE.map(psLine).join('\n') + '\ngarbage line\n');
    expect(t.size).toBe(TABLE.length);
    expect(t.get(202)).toEqual(TABLE.find((p) => p.pid === 202));
  });

  it('lsof -F output: cwd and listening ports', () => {
    expect(parseLsof('p200\nfcwd\nn/Users/me/0. Pet-projects/app\np300\nn/tmp\n')).toEqual(new Map([[200, ['/Users/me/0. Pet-projects/app']], [300, ['/tmp']]]));
    expect(portsOf('p202\nf20\nn*:5173\nn[::1]:5173\np301\nn127.0.0.1:8000\n')).toEqual(new Map([[202, [5173]], [301, [8000]]]));
  });
});

describe('naming', () => {
  it('takes the command out of the Bash wrapper and drops a leading cd', () => {
    expect(labelOf(WRAP('cd /Users/me/app && npm run dev'))).toBe('npm run dev');
    expect(labelOf(WRAP(`echo '"'"'hi'"'"'`))).toBe("echo 'hi'");
    expect(labelOf('/usr/local/bin/node server.js --port 3')).toBe('node server.js --port 3');
  });

  it('npm run dev → node vite: the engine, the tool and the script', () => {
    const t = table();
    const order = preorder(children(t), 200);
    const d = describeGroup(order, t, PORTS, 'npm run dev', 'en');
    expect(d.what).toBe('Node.js · vite dev (run dev)');
    expect(d.mainCommand).toContain('vite');
    expect(d.tree.map((n) => [n.pid, n.depth])).toEqual([[200, 0], [201, 1], [202, 2]]);
  });

  it('wait loops in the session language', () => {
    const t = new Map([[1, proc(1, 0, WRAP('while [ ! -f out.png ]; do sleep 1; done'))]]);
    const label = 'while [ ! -f out.png ]; do sleep 1; done';
    expect(describeGroup([[1, 0]], t, new Map(), label, 'en').what).toBe('shell · waits for out.png');
    expect(describeGroup([[1, 0]], t, new Map(), label, 'uk').what).toBe('shell · чекає на out.png');
  });

  it('where: project, subfolder, worktree, home', () => {
    const app = { path: '/Users/me/app', name: 'app' };
    expect(whereOf('/Users/me/app', app, '/Users/me')).toBe('app');
    expect(whereOf('/Users/me/app/web/src/x', app, '/Users/me')).toBe('app/…/src/x');
    expect(whereOf('/Users/me/app/.claude/worktrees/agent-abf0123456789', app, '/Users/me')).toBe('app ⑂ agent-abf01234');
    expect(whereOf('/Users/me/other', null, '/Users/me')).toBe('~/other');
  });
});

describe('grouping', () => {
  const build = (seen = new Map<string, SessionRef>(), self = 600) =>
    buildGroups({ table: table(), uid: 501, self, live: LIVE, projects: PROJECTS, cwds: CWDS, ports: PORTS, seen, now: NOW, lang: 'en', home: '/Users/me' });

  it('live, closed and unknown groups; skips young commands, claude and Clorbit itself', () => {
    const seen = new Map<string, SessionRef>([[`300:${Math.round((NOW - 30 * 60_000) / 1000)}`, { id: 'sess-old', title: 'Site', project: 'tool' }]]);
    const g = build(seen);
    expect(g.map((x) => [x.pid, x.state])).toEqual([[300, 'closed'], [400, 'unknown'], [200, 'active']]);
    const active = g.find((x) => x.pid === 200)!;
    expect(active.session).toEqual({ id: 'sess-live-1', title: 'Fix login', project: 'app' });
    expect(active.ports).toEqual([5173]);
    expect(active.pids).toEqual([200, 201, 202]);
    expect(g.find((x) => x.pid === 300)!.session?.id).toBe('sess-old');
    expect(g.flatMap((x) => x.pids)).not.toContain(100);
    expect(g.flatMap((x) => x.pids)).not.toContain(600);
  });

  it('remembers which session started a process', () => {
    const seen = new Map<string, SessionRef>();
    build(seen);
    expect([...seen.values()].every((r) => r.id === 'sess-live-1')).toBe(true);
    expect(seen.size).toBe(3);
  });

  it('never lists a tree that holds a Claude Code session, nor terminal multiplexers', () => {
    const extra = [
      proc(700, 1, 'tmux new -s work'), proc(701, 700, '-zsh'), proc(702, 701, '/Users/me/.local/bin/claude'),
      proc(800, 1, '/usr/local/bin/node runner.mjs'), proc(801, 800, '/Users/me/.local/bin/claude -p hi'),
    ];
    const t = new Map([...TABLE, ...extra].map((p) => [p.pid, p]));
    const cwds = new Map([...CWDS, [700, '/Users/me/app'], [800, '/Users/me/app']]);
    const g = buildGroups({ table: t, uid: 501, self: 600, live: LIVE, projects: PROJECTS, cwds, ports: PORTS, seen: new Map(), now: NOW, lang: 'en', home: '/Users/me' });
    expect(g.map((x) => x.pid)).not.toContain(700);
    expect(g.map((x) => x.pid)).not.toContain(800);
  });

  it('never lists a group that holds Clorbit or its ancestors', () => {
    // Clorbit started from the session's Bash tool (dev mode): the wrapper 200 is its ancestor.
    expect(build(new Map(), 202).map((x) => x.pid)).not.toContain(200);
  });
});

describe('stopping', () => {
  const ps = TABLE.map(psLine).join('\n');
  const runner: Runner = async (cmd, args) => {
    if (cmd === 'ps') return ps;
    if (args.includes('cwd')) return [...CWDS].map(([p, c]) => `p${p}\nfcwd\nn${c}`).join('\n');
    return 'p202\nn*:5173\np301\nn127.0.0.1:8000\n';
  };
  const fakeSignals = (stubborn: number[] = []) => {
    const alive = new Set(TABLE.map((p) => p.pid));
    const sent: [number, string][] = [];
    const s: Signaller = {
      kill: (pid, sig) => { sent.push([pid, sig]); if (sig === 'SIGKILL' || !stubborn.includes(pid)) alive.delete(pid); },
      alive: (pid) => alive.has(pid),
    };
    return { s, sent };
  };
  const scanner = (signals: Signaller) => new ProcsScanner({
    dataDir: '/nonexistent/clorbit-test', live: () => LIVE, projects: () => PROJECTS, run: runner, signals,
    platform: 'darwin', self: 600, uid: 501, graceMs: 50,
  });
  const startOf = (pid: number) => Math.round(TABLE.find((p) => p.pid === pid)!.start / 1000) * 1000;

  it('stops a listed group, children first', async () => {
    const { s, sent } = fakeSignals();
    const r = await scanner(s).stopGroup(200, startOf(200), [200, 201, 202]);
    expect(r).toEqual({ ok: true, stopped: 3, survivors: [] });
    expect(sent).toEqual([[202, 'SIGTERM'], [201, 'SIGTERM'], [200, 'SIGTERM']]);
  });

  it('SIGKILL for a process that ignores SIGTERM', async () => {
    const { s, sent } = fakeSignals([301]);
    const r = await scanner(s).stopGroup(300, startOf(300), [300, 301]);
    expect(r.ok).toBe(true);
    expect(sent).toContainEqual([301, 'SIGKILL']);
  });

  it('refuses a reused pid, an unlisted process and a gone one', async () => {
    const { s, sent } = fakeSignals();
    const sc = scanner(s);
    expect((await sc.stopGroup(200, startOf(200) - 60_000, [200])).error).toBe('gone');
    expect((await sc.stopGroup(100, startOf(100), [100])).error).toBe('not-listed'); // claude itself
    expect((await sc.stopGroup(600, startOf(600), [600])).error).toBe('not-listed'); // Clorbit
    expect((await sc.stopGroup(90, startOf(90), [90])).error).toBe('not-listed'); // a terminal app
    expect((await sc.stopGroup(99_999, NOW, [99_999])).error).toBe('gone');
    expect(sent).toEqual([]);
  });

  it('signals only the pids the user confirmed', async () => {
    const { s, sent } = fakeSignals();
    const r = await scanner(s).stopGroup(200, startOf(200), [200, 201]); // 202 appeared after the dialog opened
    expect(r).toMatchObject({ ok: true, stopped: 2 });
    expect(sent.map(([p]) => p)).not.toContain(202);
  });

  it('no SIGKILL for a pid that another process took over during the grace period', async () => {
    let calls = 0;
    // The second ps (before SIGKILL) shows 301 with another start time: a new process owns the pid.
    const swapping: Runner = async (cmd, args) => {
      if (cmd !== 'ps') return runner(cmd, args);
      calls++;
      return calls === 1 ? ps : TABLE.map((p) => (p.pid === 301 ? psLine({ ...p, start: NOW - 1000, command: 'other' }) : psLine(p))).join('\n');
    };
    const { s, sent } = fakeSignals([301]);
    const sc = new ProcsScanner({ dataDir: '/nonexistent/clorbit-test', live: () => LIVE, projects: () => PROJECTS, run: swapping, signals: s, platform: 'darwin', self: 600, uid: 501, graceMs: 50 });
    await sc.stopGroup(300, startOf(300), [300, 301]);
    expect(sent).not.toContainEqual([301, 'SIGKILL']);
  });

  it('unsupported platforms list nothing and stop nothing', async () => {
    const sc = new ProcsScanner({ dataDir: '/nonexistent', live: () => [], projects: () => new Map(), platform: 'win32', run: runner });
    expect(await sc.report('en')).toMatchObject({ supported: false, groups: [] });
    expect((await sc.stopGroup(200, NOW, [200])).error).toBe('unsupported');
    expect(sc.counts()).toBeNull();
  });
});
