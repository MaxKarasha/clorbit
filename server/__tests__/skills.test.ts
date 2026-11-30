// Skill inventory: own, synced (claude.ai), plugin and project skills read from disk; frontmatter, project families,
// plugin installs, explicit references and duplicates.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { SkillDef } from '../../shared/api.ts';
import { familyOf, findRefs, scanSkills } from '../skills';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'clorbit-skills-test-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const write = (p: string, text: string) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
};
const skill = (dir: string, name: string, body: string, fm: string | null = `name: ${name}\ndescription: ${name} does things`) =>
  write(path.join(dir, name, 'SKILL.md'), fm === null ? body : `---\n${fm}\n---\n${body}`);
const gitRepo = (dir: string, url: string | null) => {
  fs.mkdirSync(path.join(dir, '.git'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.git', 'config'), url ? `[core]\n\tbare = false\n[remote "origin"]\n\turl = ${url}\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n` : '[core]\n');
};

// ---------- fixture ----------
const claude = path.join(tmp, 'claude');
const own = path.join(claude, 'skills');
skill(own, 'design-variants', 'Use `frontend-design` and then /superpowers:writing-plans. Also see `ghost` and `frontend-design`.\n', 'name: design-variants\ndescription: "Draw several\n  variants of a design"');
skill(own, 'plain', 'No header at all, just text. Mentions figma and design-variants as bare words.\n', null);
write(path.join(own, 'crlf', 'SKILL.md'), '---\r\nname: crlf\r\ndescription: windows line ends\r\n---\r\nBody\r\n');
write(path.join(own, 'broken', 'SKILL.md'), '---\nname: broken\ndescription: never closed\nBody without a closing line\n');
skill(own, 'frontend-design', 'My own copy.\n');
write(path.join(own, 'frontend-design', 'node_modules', 'x', 'index.js'), 'x');
write(path.join(own, 'frontend-design', '.git', 'HEAD'), 'x');
write(path.join(own, 'frontend-design', 'refs', 'guide.md'), 'See `design-variants`.');
for (let i = 0; i < 230; i++) write(path.join(own, 'plain', 'many', `f${i}.txt`), 'x');
// synced claude.ai skills
skill(path.join(own, 'synced', 'bucket-1'), 'docx', 'Word documents. Self: `docx`.\n');

// plugins: superpowers (user install), hyperframes (user), frontend-design (project install only)
const cache = path.join(claude, 'plugins', 'cache', 'mkt');
const spUser = path.join(cache, 'superpowers', '7.0.2');
const spProj = path.join(cache, 'superpowers', '6.0.0');
skill(path.join(spUser, 'skills'), 'writing-plans', 'Then use `executing-plans` or `superpowers:brainstorming`.\n');
skill(path.join(spUser, 'skills'), 'executing-plans', 'Executes.\n');
skill(path.join(spUser, 'skills'), 'brainstorming', 'Ideas. Then `writing-plans`.\n');
skill(path.join(spProj, 'skills'), 'old-only', 'Only in the old version.\n');
skill(path.join(cache, 'superpowers', '5.0.0', 'skills'), 'stray', 'A stray version folder.\n');
skill(path.join(cache, 'hyperframes', '1.0.0', 'skills'), 'figma', 'Figma.\n');
const fdPath = path.join(cache, 'frontend-design', 'unknown');
skill(path.join(fdPath, 'skills'), 'frontend-design', 'Plugin copy.\n');

const projA1 = path.join(tmp, 'work', 'portal');
const projA2 = path.join(tmp, 'work2', 'portal-clone');
const projB = path.join(tmp, 'other', 'portal');
const projNoGit = path.join(tmp, 'nogit');
const projGone = path.join(tmp, 'gone');
gitRepo(projA1, 'git@github.com:me/portal.git');
gitRepo(projA2, 'https://github.com/me/portal');
gitRepo(projB, 'git@gitlab.example.com:team/portal.git');
skill(path.join(projA1, '.claude', 'skills'), 'qes', 'Signing v1.\n');
skill(path.join(projA2, '.claude', 'skills'), 'qes', 'Signing v2, edited.\n');
skill(path.join(projB, '.claude', 'skills'), 'qes', 'Another team.\n');
skill(path.join(projNoGit, '.claude', 'skills'), 'local-only', 'Local.\n');
// The project install of frontend-design is enabled in that project's settings.
write(path.join(projNoGit, '.claude', 'settings.json'), JSON.stringify({ enabledPlugins: { 'frontend-design@mkt': true } }));

write(path.join(claude, 'plugins', 'installed_plugins.json'), JSON.stringify({
  version: 2,
  plugins: {
    'superpowers@mkt': [
      { scope: 'project', projectPath: projA1, installPath: spProj, version: '6.0.0', lastUpdated: '2026-01-01T00:00:00Z' },
      { scope: 'user', installPath: spUser, version: '7.0.2', lastUpdated: '2025-01-01T00:00:00Z' },
    ],
    'hyperframes@mkt': [{ scope: 'user', installPath: path.join(cache, 'hyperframes', '1.0.0'), version: '1.0.0' }],
    'frontend-design@mkt': [{ scope: 'project', projectPath: projNoGit, installPath: fdPath, version: 'unknown' }],
  },
}));

const all = scanSkills({
  claudeDir: claude,
  projectDirs: [projA1, projA2, projB, projNoGit, projGone, path.join(projA1, 'src')],
  userEnabledPlugins: { 'superpowers@mkt': true, 'hyperframes@mkt': false },
});
const by = (id: string) => all.find((s) => s.id === id) as SkillDef;

describe('own and synced skills', () => {
  it('reads the frontmatter, folding continuation lines and stripping quotes', () => {
    const s = by('own:design-variants');
    expect(s.description).toBe('Draw several variants of a design');
    expect(s.frontmatter.name).toBe('design-variants');
    expect(s.qualified).toBe('design-variants');
    expect(s.source).toMatchObject({ kind: 'own', group: 'own' });
  });
  it('a folder without a header, with CRLF or with a broken header still appears', () => {
    expect(by('own:plain')).toMatchObject({ name: 'plain', description: '' });
    expect(by('own:crlf').description).toBe('windows line ends');
    expect(by('own:broken')).toMatchObject({ name: 'broken', description: '' });
  });
  it('synced claude.ai skills are their own kind and are not listed as own', () => {
    expect(by('synced:docx')).toMatchObject({ qualified: 'anthropic-skills:docx', source: { kind: 'synced', group: 'synced' } });
    expect(all.some((s) => s.id === 'own:synced' || s.id === 'own:docx')).toBe(false);
  });
  it('lists files without node_modules and .git, capped at 200', () => {
    const fd = by('own:frontend-design');
    expect(fd.files.map((f) => f.rel).sort()).toEqual(['SKILL.md', 'refs/guide.md']);
    expect(by('own:plain').files.length).toBe(200);
    expect(fd.bodyBytes).toBeGreaterThan(0);
    expect(fd.tokensApprox).toBe(Math.round(fs.readFileSync(path.join(own, 'frontend-design', 'SKILL.md'), 'utf8').length / 3.6));
  });
});

describe('plugin skills', () => {
  it('one card per skill, all installs listed, content from the user install', () => {
    const wp = by('plugin:superpowers@mkt:writing-plans');
    expect(wp.qualified).toBe('superpowers:writing-plans');
    expect(wp.source).toMatchObject({ kind: 'plugin', plugin: 'superpowers', marketplace: 'mkt', group: 'plugin:superpowers', enabled: true });
    expect(wp.source.installs).toHaveLength(2);
    expect(wp.dir.startsWith(spUser)).toBe(true);
    expect(all.some((s) => s.name === 'old-only' || s.name === 'stray')).toBe(false);
  });
  it('enabled: user settings, or the project settings for a project install', () => {
    expect(by('plugin:hyperframes@mkt:figma').source.enabled).toBe(false);
    expect(by('plugin:frontend-design@mkt:frontend-design').source.enabled).toBe(true);
  });
});

describe('project skills', () => {
  it('clones of one repo merge into one card with copies and variants', () => {
    const q = by('project:github.com/me/portal:qes');
    expect(q.copies).toHaveLength(2);
    expect(q.variants).toBe(2);
    expect(q.source).toMatchObject({ kind: 'project', family: 'github.com/me/portal', group: 'project:github.com/me/portal', label: 'portal' });
  });
  it('the same name in another repo is a separate card', () => {
    expect(by('project:gitlab.example.com/team/portal:qes')).toBeDefined();
    expect(all.filter((s) => s.name === 'qes')).toHaveLength(2);
  });
  it('a folder without git falls back to its name; a missing folder is skipped', () => {
    expect(by('project:nogit:local-only')).toBeDefined();
    expect(familyOf(projGone)).toBe('gone');
    expect(familyOf(projA1)).toBe('github.com/me/portal');
  });
});

describe('project skills in a repo subfolder', () => {
  it('take the family of the repo, so unrelated repos with the same subfolder name stay apart', () => {
    const base = path.join(tmp, 'mono');
    const m1 = path.join(base, 'mono-a'), m2 = path.join(base, 'mono-b'), other = path.join(base, 'other');
    gitRepo(m1, 'git@github.com:me/mono.git');
    gitRepo(m2, 'https://github.com/me/mono');
    gitRepo(other, 'git@github.com:else/other.git');
    for (const r of [m1, m2]) skill(path.join(r, 'packages', 'web', '.claude', 'skills'), 'ship', 'Ship.\n');
    skill(path.join(other, 'web', '.claude', 'skills'), 'ship', 'Other ship.\n');
    const res = scanSkills({ claudeDir: path.join(base, 'none'), projectDirs: [path.join(m1, 'packages', 'web'), path.join(m2, 'packages', 'web', 'src'), path.join(other, 'web')], userEnabledPlugins: {} });
    fs.mkdirSync(path.join(m2, 'packages', 'web', 'src'), { recursive: true });
    const again = scanSkills({ claudeDir: path.join(base, 'none'), projectDirs: [path.join(m1, 'packages', 'web'), path.join(m2, 'packages', 'web', 'src'), path.join(other, 'web')], userEnabledPlugins: {} });
    expect(res.map((x) => x.id).sort()).toEqual(['project:github.com/else/other:ship', 'project:github.com/me/mono:ship']);
    expect(again.find((x) => x.id === 'project:github.com/me/mono:ship')!.copies).toHaveLength(2);
  });
});

describe('references and duplicates', () => {
  it('backticks, /commands and qualified names resolve; self-mentions are dropped', () => {
    const dv = by('own:design-variants');
    expect(dv.refsOut.sort()).toEqual(['own:frontend-design', 'plugin:superpowers@mkt:writing-plans']);
    expect(by('synced:docx').refsOut).toEqual([]);
    const wp = by('plugin:superpowers@mkt:writing-plans');
    expect(wp.refsOut.sort()).toEqual(['plugin:superpowers@mkt:brainstorming', 'plugin:superpowers@mkt:executing-plans']);
  });
  it('bare words never count', () => {
    expect(by('own:plain').refsOut).toEqual([]);
  });
  it('claude.ai skills are generic words: outside their group only the qualified name counts', () => {
    const self = by('own:plain');
    expect(findRefs('types: `docx`, /docx', self, all).ids).toEqual([]);
    expect(findRefs('use /anthropic-skills:docx', self, all).ids).toEqual(['synced:docx']);
  });
  it('a bare name prefers its own group, then own skills; refs from other .md files count', () => {
    expect(by('plugin:superpowers@mkt:brainstorming').refsOut).toEqual(['plugin:superpowers@mkt:writing-plans']);
    expect(by('own:frontend-design').refsOut).toEqual(['own:design-variants']);
  });
  it('an ambiguous bare name is kept unresolved', () => {
    const self = { ...by('own:plain'), id: 'x:y', source: { kind: 'project', group: 'project:zzz', label: 'zzz' } } as SkillDef;
    expect(findRefs('use `qes`', self, all)).toEqual({ ids: [], unresolved: ['qes'] });
  });
  it('the same bare name in two sources is a duplicate on both', () => {
    expect(by('own:frontend-design').duplicateOf).toEqual(['plugin:frontend-design@mkt:frontend-design']);
    expect(by('plugin:frontend-design@mkt:frontend-design').duplicateOf).toEqual(['own:frontend-design']);
  });
});

describe('rescans', () => {
  it('see added, removed and edited sibling files without a change to SKILL.md', () => {
    const base = path.join(tmp, 'rescan');
    skill(path.join(base, 'skills'), 'a', 'Body.\n');
    skill(path.join(base, 'skills'), 'b', 'Body.\n');
    const env = { claudeDir: base, projectDirs: [], userEnabledPlugins: {} };
    const get = () => scanSkills(env).find((x) => x.id === 'own:a')!;
    expect(get().files.map((f) => f.rel)).toEqual(['SKILL.md']);
    write(path.join(base, 'skills', 'a', 'notes.md'), 'Then `b`.');
    expect(get().files.map((f) => f.rel)).toEqual(['SKILL.md', 'notes.md']);
    expect(get().refsOut).toEqual(['own:b']);
    fs.rmSync(path.join(base, 'skills', 'a', 'notes.md'));
    expect(get().files.map((f) => f.rel)).toEqual(['SKILL.md']);
    expect(get().refsOut).toEqual([]);
  });
});

describe('scale', () => {
  it('scans 150 skills: cold within a second, warm (unchanged files) well under 100 ms', () => {
    const big = path.join(tmp, 'big');
    for (let i = 0; i < 150; i++) skill(path.join(big, 'skills'), `s${i}`, `Uses \`s${(i + 1) % 150}\` and /s${(i + 7) % 150}.\n`.repeat(20));
    const env = { claudeDir: big, projectDirs: [], userEnabledPlugins: {} };
    // CPU time of this process (wall time on a busy machine measures the machine).
    const cpu = (f: () => void) => { const c0 = process.cpuUsage(); f(); const c = process.cpuUsage(c0); return (c.user + c.system) / 1000; };
    let res: SkillDef[] = [];
    const cold = cpu(() => { res = scanSkills(env); });
    const warm = cpu(() => scanSkills(env));
    expect(res).toHaveLength(150);
    expect(res.find((s) => s.id === 'own:s0')!.refsOut.sort()).toEqual(['own:s1', 'own:s7']);
    expect(cold).toBeLessThan(process.env.CI ? 3000 : 1000);
    expect(warm).toBeLessThan(process.env.CI ? 250 : 100);
  });
});
