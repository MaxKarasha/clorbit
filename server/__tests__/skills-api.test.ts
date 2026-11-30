// Skills API: usage joined to the inventory (Skill calls + slash commands, ambiguous names by the session's folder),
// co-usage, inverse references, and the path safety of skill files.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { resolveSkillPath, skillDetail, skillFile, skillsReport } from '../skills-api';
import { scanSkills } from '../skills';
import { scanText } from '../scanner';
import { Store } from '../store';
import { localDate } from '../util';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'clorbit-skills-api-')));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
const write = (p: string, text: string | Buffer) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
};
const skill = (dir: string, name: string, body = 'Body.\n') => write(path.join(dir, name, 'SKILL.md'), `---\nname: ${name}\ndescription: ${name}\n---\n${body}`);
const repo = (dir: string, url: string) => write(path.join(dir, '.git', 'config'), `[remote "origin"]\n\turl = ${url}\n`);

const claude = path.join(tmp, 'claude');
skill(path.join(claude, 'skills'), 'design-variants', 'Uses `deploy`.\n');
skill(path.join(claude, 'skills'), 'deploy');
skill(path.join(claude, 'skills'), 'lonely');
write(path.join(claude, 'skills', 'lonely', 'img.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 1, 2, 3]));
write(path.join(claude, 'skills', 'lonely', 'big.md'), 'x'.repeat(300 * 1024));
write(path.join(tmp, 'outside.txt'), 'secret');
fs.symlinkSync(path.join(tmp, 'outside.txt'), path.join(claude, 'skills', 'lonely', 'link.txt'));
const projDeploy = path.join(tmp, 'p-deploy');
const projA = path.join(tmp, 'a-clone');
const projB = path.join(tmp, 'b-clone');
const projX = path.join(tmp, 'x-elsewhere');
repo(projDeploy, 'git@github.com:me/deployer.git');
repo(projA, 'git@github.com:me/a.git');
repo(projB, 'git@github.com:me/b.git');
fs.mkdirSync(projX, { recursive: true });
skill(path.join(projDeploy, '.claude', 'skills'), 'deploy');
skill(path.join(projA, '.claude', 'skills'), 'qes');
skill(path.join(projB, '.claude', 'skills'), 'qes');
const inv = scanSkills({ claudeDir: claude, projectDirs: [projDeploy, projA, projB], userEnabledPlugins: {} });

const now = Date.now();
const today = localDate(now);
const iso = new Date(now).toISOString();
let seq = 0;
const store = new Store(path.join(tmp, 'none'), null, { knownPlugins: [] });
function session(sid: string, cwd: string, uses: { load?: string; run?: string }[]) {
  const lines = uses.map((u) => JSON.stringify(u.run
    ? { type: 'user', timestamp: iso, sessionId: sid, cwd, message: { role: 'user', content: `<command-name>/${u.run}</command-name>` } }
    : { type: 'assistant', timestamp: iso, sessionId: sid, cwd, requestId: `r${seq++}`, message: { id: `m${seq++}`, model: 'claude-opus-5-5', content: [{ type: 'tool_use', id: `t${seq++}`, name: 'Skill', input: { skill: u.load } }], usage: { input_tokens: 1, output_tokens: 1 } } }));
  (store as any).put(scanText(`/p/-w/${sid}.jsonl`, { sessionId: sid, agentId: null, projectDir: '-w' }, lines.join('\n'), { knownPlugins: [] }));
}
session('s-1', projX, [{ load: 'design-variants' }, { load: 'deploy' }]);
session('s-2', projX, [{ run: 'design-variants' }, { run: 'clear' }, { run: 'deploy' }]);
session('s-3', projDeploy, [{ load: 'deploy' }, { load: 'lonely' }]);
session('s-4', path.join(projB, 'src'), [{ load: 'qes' }]);
session('s-5', projX, [{ run: 'qes' }]);

const range = { from: today, to: today };
const report = skillsReport(store, range, inv);
const row = (id: string) => report.skills.find((s) => s.id === id)!;

describe('usage', () => {
  it('counts Skill calls and slash commands, sessions apart', () => {
    expect(row('own:design-variants')).toMatchObject({ uses: 2, sessions: 2 });
    expect(row('own:design-variants').lastUsed).toBeGreaterThan(0);
  });
  it('a personal skill wins over a project skill of the same name', () => {
    expect(row('own:deploy')).toMatchObject({ uses: 3, sessions: 3 });
    expect(row('project:github.com/me/deployer:deploy')).toMatchObject({ uses: 0, sessions: 0, lastUsed: null });
  });
  it('project skills of the same name go to the repo the session ran in; otherwise unattributed', () => {
    expect(row('project:github.com/me/b:qes').uses).toBe(1);
    expect(row('project:github.com/me/a:qes').uses).toBe(0);
    expect(report.unattributedRuns).toEqual({ qes: 1 });
  });
  it('built-in commands are not skills', () => {
    expect(JSON.stringify(report)).not.toContain('"clear"');
  });
});

describe('links', () => {
  it('co-usage keeps pairs seen in at least two sessions', () => {
    expect(report.co).toContainEqual(['own:deploy', 'own:design-variants', 2]);
    expect(report.co.some(([a, b]) => a === 'own:lonely' || b === 'own:lonely')).toBe(false);
  });
  it('refsIn is the inverse of refsOut', () => {
    expect(row('own:design-variants').refsOut).toEqual(['own:deploy']);
    expect(row('own:deploy').refsIn).toEqual(['own:design-variants']);
    expect(row('own:lonely').refsIn).toEqual([]);
  });
  it('the list leaves out files but says how many', () => {
    expect((row('own:lonely') as any).files).toBeUndefined();
    expect(row('own:lonely').fileCount).toBe(3); // the symlink is not listed
  });
});

describe('detail and files', () => {
  it('detail carries the body and a per-day series', () => {
    const d = skillDetail(store, 'own:deploy', range, inv)!;
    expect(d.body).toContain('Body.');
    expect(d.truncated).toBe(false);
    expect(d.series).toEqual([{ date: today, uses: 3 }]);
    expect(skillDetail(store, 'own:nope', range, inv)).toBeNull();
  });
  it('rejects paths that leave the skill folder', () => {
    const lonely = inv.find((s) => s.id === 'own:lonely')!;
    expect(resolveSkillPath(lonely)).toBe(path.join(lonely.dir, 'SKILL.md'));
    expect(resolveSkillPath(lonely, '../deploy/SKILL.md')).toBeNull();
    expect(resolveSkillPath(lonely, '/etc/passwd')).toBeNull();
    expect(resolveSkillPath(lonely, 'missing.md')).toBeNull();
    expect(resolveSkillPath({ ...lonely, files: [...lonely.files, { rel: 'link.txt', bytes: 6 }] }, 'link.txt')).toBeNull();
  });
  it('binary files are flagged, big ones truncated at 256 KB', () => {
    expect(skillFile(store, 'own:lonely', 'img.png', inv)).toEqual({ rel: 'img.png', binary: true });
    const big = skillFile(store, 'own:lonely', 'big.md', inv)!;
    expect(big.truncated).toBe(true);
    expect(big.text!.length).toBe(256 * 1024);
    expect(skillFile(store, 'own:lonely', '../../x', inv)).toBeNull();
  });
});
