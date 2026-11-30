// Demo skills: an invented inventory over own skills, three plugins, claude.ai skills and two repos, with usage,
// explicit references and co-usage. Deterministic per range. Matches the acme-tools recommendation card.
import type { Range, SkillDef, SkillDetail, SkillFileText, SkillKind, SkillRow, SkillSource, SkillsReport } from '@shared/api';
import { hashStr, rng } from './rng';

const DAY = 86_400_000;
const HOME = '~';

interface Seed { name: string; desc: string; uses: number; lastDays: number | null; refs?: string[] }
interface GroupSeed { kind: SkillKind; key: string; label: string; plugin?: string; marketplace?: string; enabled?: boolean; family?: string; dir: string; skills: Seed[] }

const GROUPS: GroupSeed[] = [
  {
    kind: 'own', key: 'own', label: 'own', dir: `${HOME}/.claude/skills`,
    skills: [
      { name: 'release-notes', desc: 'Write release notes from merged pull requests, grouped by area.', uses: 22, lastDays: 1, refs: ['pr-summary', 'changelog-style'] },
      { name: 'pr-summary', desc: 'Summarize a pull request for reviewers: what changed, why, how to test.', uses: 41, lastDays: 0 },
      { name: 'changelog-style', desc: 'House rules for changelog entries.', uses: 6, lastDays: 3 },
      { name: 'api-review', desc: 'Review an HTTP API change for naming, errors and backwards compatibility.', uses: 17, lastDays: 2, refs: ['planner:code-review', 'api-conventions'] },
      { name: 'incident-report', desc: 'Draft a blameless incident report from a Slack thread and logs.', uses: 4, lastDays: 9, refs: ['anthropic-skills:docx'] },
      { name: 'ui-polish', desc: 'Final pass over a screen: spacing, states, motion, contrast.', uses: 12, lastDays: 2, refs: ['frontend-design', 'design-kit:palette'] },
      { name: 'frontend-design', desc: 'My own take on distinctive frontend design.', uses: 9, lastDays: 4 },
      { name: 'screenshot-diff', desc: 'Compare before/after screenshots and list visual regressions.', uses: 0, lastDays: 48 },
      { name: 'old-deploy', desc: 'Deploy to the legacy VM cluster (pre-Kubernetes).', uses: 0, lastDays: null },
      { name: 'weekly-digest', desc: 'Weekly digest of what the team shipped.', uses: 3, lastDays: 6, refs: ['release-notes', 'anthropic-skills:pdf'] },
    ],
  },
  {
    kind: 'plugin', key: 'plugin:planner', label: 'planner', plugin: 'planner', marketplace: 'community', enabled: true, dir: `${HOME}/.claude/plugins/cache/community/planner/2.4.0/skills`,
    skills: [
      { name: 'brainstorm', desc: 'Turn an idea into a design through questions, one at a time.', uses: 19, lastDays: 0, refs: ['planner:write-plan'] },
      { name: 'write-plan', desc: 'Write an implementation plan with bite-sized, tested tasks.', uses: 16, lastDays: 0, refs: ['planner:run-plan', 'planner:tdd'] },
      { name: 'run-plan', desc: 'Execute a plan task by task with checkpoints.', uses: 14, lastDays: 1, refs: ['planner:tdd', 'planner:verify', 'planner:code-review'] },
      { name: 'tdd', desc: 'Red, green, refactor. No code without a failing test.', uses: 25, lastDays: 0 },
      { name: 'verify', desc: 'Evidence before claims: run the checks, read the output.', uses: 21, lastDays: 0 },
      { name: 'code-review', desc: 'Review a diff for correctness, then style.', uses: 11, lastDays: 1, refs: ['planner:verify'] },
      { name: 'debugging', desc: 'Find the root cause before fixing anything.', uses: 8, lastDays: 2, refs: ['planner:tdd'] },
    ],
  },
  {
    kind: 'plugin', key: 'plugin:acme-tools', label: 'acme-tools', plugin: 'acme-tools', marketplace: 'acme-internal', enabled: true, dir: `${HOME}/.claude/plugins/cache/acme-internal/acme-tools/1.8.2/skills`,
    skills: [
      { name: 'api-conventions', desc: 'ACME API naming, pagination and error format.', uses: 13, lastDays: 1 },
      { name: 'db-migrations', desc: 'Safe Postgres migrations: locks, backfills, rollbacks.', uses: 5, lastDays: 6, refs: ['api-conventions'] },
      { name: 'release-checklist', desc: 'The release checklist for ACME services.', uses: 0, lastDays: null, refs: ['legacy-deploy'] },
      { name: 'oncall-runbook', desc: 'On-call runbook: alerts, dashboards, escalation.', uses: 0, lastDays: 64 },
      { name: 'legacy-deploy', desc: 'Deploy the monolith with the old scripts.', uses: 0, lastDays: null },
      { name: 'jira-sync', desc: 'Sync task status to Jira.', uses: 0, lastDays: 41 },
      { name: 'style-guide', desc: 'ACME writing style guide.', uses: 0, lastDays: 33 },
    ],
  },
  {
    kind: 'plugin', key: 'plugin:design-kit', label: 'design-kit', plugin: 'design-kit', marketplace: 'community', enabled: false, dir: `${HOME}/.claude/plugins/cache/community/design-kit/0.9.1/skills`,
    skills: [
      { name: 'frontend-design', desc: 'Distinctive, production-grade frontend interfaces.', uses: 0, lastDays: 21, refs: ['design-kit:palette', 'design-kit:type-scale'] },
      { name: 'palette', desc: 'Build an accessible color palette from one brand color.', uses: 2, lastDays: 12 },
      { name: 'type-scale', desc: 'A modular type scale with line heights.', uses: 0, lastDays: 30 },
    ],
  },
  {
    kind: 'synced', key: 'synced', label: 'claude.ai', dir: `${HOME}/.claude/skills/synced/workspace`,
    skills: [
      { name: 'docx', desc: 'Create and edit Word documents.', uses: 3, lastDays: 9 },
      { name: 'pdf', desc: 'Read, merge, split and fill PDF files.', uses: 2, lastDays: 6 },
      { name: 'xlsx', desc: 'Spreadsheets with formulas and charts.', uses: 1, lastDays: 15 },
      { name: 'pptx', desc: 'Slide decks.', uses: 0, lastDays: 70 },
    ],
  },
  {
    kind: 'project', key: 'project:github.com/acme/aurora-web', label: 'aurora-web', family: 'github.com/acme/aurora-web', dir: `${HOME}/work/aurora-web/.claude/skills`,
    skills: [
      { name: 'deploy-preview', desc: 'Deploy a preview environment for the current branch.', uses: 10, lastDays: 1, refs: ['feature-flags', 'qa-checklist'] },
      { name: 'feature-flags', desc: 'Add, roll out and clean up feature flags.', uses: 7, lastDays: 2 },
      { name: 'qa-checklist', desc: 'What QA checks before a web release.', uses: 5, lastDays: 3, refs: ['ui-polish'] },
      { name: 'storybook', desc: 'Write stories for new components.', uses: 2, lastDays: 8, refs: ['frontend-design'] },
    ],
  },
  {
    kind: 'project', key: 'project:github.com/acme/billing-service', label: 'billing-service', family: 'github.com/acme/billing-service', dir: `${HOME}/work/billing-service/.claude/skills`,
    skills: [
      { name: 'ledger-rules', desc: 'Double-entry rules of the billing ledger.', uses: 6, lastDays: 2, refs: ['db-migrations'] },
      { name: 'invoice-pdf', desc: 'Render invoices as PDF.', uses: 3, lastDays: 4, refs: ['anthropic-skills:pdf', 'ledger-rules'] },
      { name: 'qa-checklist', desc: 'What QA checks before a billing release.', uses: 1, lastDays: 11, refs: ['ledger-rules'] },
    ],
  },
];

const CO: [string, string, number][] = [
  ['brainstorm', 'write-plan', 9], ['write-plan', 'run-plan', 8], ['run-plan', 'verify', 7], ['tdd', 'verify', 11],
  ['pr-summary', 'release-notes', 6], ['api-review', 'api-conventions', 5], ['ui-polish', 'frontend-design', 4],
  ['deploy-preview', 'feature-flags', 4], ['tdd', 'debugging', 3], ['ledger-rules', 'db-migrations', 3], ['pr-summary', 'code-review', 3],
];

function idOf(g: GroupSeed, name: string): string {
  if (g.kind === 'plugin') return `plugin:${g.plugin}@${g.marketplace}:${name}`;
  if (g.kind === 'project') return `project:${g.family}:${name}`;
  return `${g.kind}:${name}`;
}
function qualifiedOf(g: GroupSeed, name: string): string {
  if (g.kind === 'plugin') return `${g.plugin}:${name}`;
  if (g.kind === 'synced') return `anthropic-skills:${name}`;
  return name;
}

function filesOf(name: string, uses: number): { rel: string; bytes: number }[] {
  const r = rng(`files:${name}`);
  const out = [{ rel: 'SKILL.md', bytes: r.int(1800, 9000) }];
  if (uses % 3 === 0) out.push({ rel: 'references/examples.md', bytes: r.int(900, 4000) });
  if (name.includes('deploy') || name.includes('migrations')) out.push({ rel: 'scripts/check.sh', bytes: r.int(300, 1200) });
  if (name === 'palette' || name === 'ui-polish') out.push({ rel: 'assets/swatches.png', bytes: 18_422 });
  return out;
}

interface Built { defs: SkillDef[]; seeds: Map<string, Seed> }
let built: Built | null = null;

function build(): Built {
  if (built) return built;
  const defs: SkillDef[] = [];
  const seeds = new Map<string, Seed>();
  for (const g of GROUPS) {
    for (const s of g.skills) {
      const source: SkillSource = { kind: g.kind, group: g.key, label: g.label };
      if (g.kind === 'plugin') Object.assign(source, { plugin: g.plugin, marketplace: g.marketplace, enabled: g.enabled, installs: [{ scope: 'user' }] });
      if (g.kind === 'project') Object.assign(source, { family: g.family, projects: [g.label] });
      const files = filesOf(s.name, s.uses);
      const id = idOf(g, s.name);
      const d: SkillDef = {
        id, name: s.name, qualified: qualifiedOf(g, s.name), source,
        description: s.desc, frontmatter: { name: s.name, description: s.desc },
        dir: `${g.dir}/${s.name}`, files, bodyBytes: files[0].bytes, tokensApprox: Math.round(files[0].bytes / 3.6), refsOut: [],
      };
      if (id === 'project:github.com/acme/aurora-web:deploy-preview') {
        d.copies = [{ dir: d.dir, project: 'aurora-web' }, { dir: `${HOME}/work/aurora-web-hotfix/.claude/skills/deploy-preview`, project: 'aurora-web-hotfix' }];
        d.variants = 2;
        source.projects = ['aurora-web', 'aurora-web-hotfix'];
      }
      defs.push(d);
      seeds.set(id, s);
    }
  }
  // Resolve refs like the server: qualified names exactly, bare names in the same group, then own, then unique.
  for (const g of GROUPS) for (const s of g.skills) {
    const self = defs.find((d) => d.id === idOf(g, s.name))!;
    for (const ref of s.refs ?? []) {
      const hit = ref.includes(':')
        ? defs.find((d) => d.qualified === ref)
        : defs.find((d) => d.name === ref && d.source.group === g.key) ?? defs.find((d) => d.name === ref && d.source.kind === 'own') ?? defs.find((d) => d.name === ref);
      if (hit && hit.id !== self.id) self.refsOut.push(hit.id);
    }
    self.refsOut.sort();
  }
  for (const d of defs) {
    const same = defs.filter((o) => o.name === d.name && o.id !== d.id).map((o) => o.id);
    if (same.length) d.duplicateOf = same;
  }
  built = { defs, seeds };
  return built;
}

function days(r: Range): number {
  const a = new Date(`${r.from}T00:00:00`).getTime();
  const b = new Date(`${r.to}T00:00:00`).getTime();
  return Math.max(1, Math.round((b - a) / DAY) + 1);
}

function usage(id: string, s: Seed, r: Range, now: number) {
  const scale = Math.min(3, days(r) / 14);
  const inRange = s.lastDays !== null && s.lastDays < days(r);
  const uses = inRange ? Math.max(s.uses ? 1 : 0, Math.round(s.uses * scale)) : 0;
  const sessions = Math.max(uses ? 1 : 0, Math.round(uses * (0.55 + (hashStr(id) % 30) / 100)));
  return { uses, sessions, lastUsed: s.lastDays === null ? null : now - s.lastDays * DAY - (hashStr(id) % 9) * 3_600_000 };
}

function refsIn(defs: SkillDef[], id: string): string[] {
  return defs.filter((d) => d.refsOut.includes(id)).map((d) => d.id).sort();
}

export function mockSkills(r: Range, now = Date.now()): SkillsReport {
  const { defs, seeds } = build();
  const skills: SkillRow[] = defs.map(({ files, ...d }) => ({ ...d, ...usage(d.id, seeds.get(d.id)!, r, now), refsIn: refsIn(defs, d.id), fileCount: files.length }));
  // A co-used name: the enabled, non-project skill first (own frontend-design over design-kit's), else any.
  const byName = (n: string) => (defs.find((d) => d.name === n && d.source.kind !== 'project' && d.source.enabled !== false) ?? defs.find((d) => d.name === n))!.id;
  const scale = Math.min(3, days(r) / 14);
  const co: [string, string, number][] = CO.map(([a, b, n]): [string, string, number] => {
    const [x, y] = [byName(a), byName(b)].sort();
    return [x, y, Math.max(2, Math.round(n * scale))];
  });
  return { skills, co, unattributedRuns: days(r) >= 7 ? { 'qa-checklist': 2 } : {}, scannedAt: now };
}

function bodyOf(d: SkillDef): string {
  const refs = d.refsOut.map((id) => build().defs.find((x) => x.id === id)!.qualified);
  const lines = [
    `# ${d.name}`,
    '',
    d.description,
    '',
    '## When to use',
    '',
    `- The user asks for **${d.name.replace(/-/g, ' ')}**, or the task clearly needs it.`,
    '- Before you start, read the files the task touches and say what you plan to change.',
    '- Keep the result small and reviewable.',
    '',
    '## Steps',
    '',
    '1. Collect the inputs: the diff, the ticket, the logs.',
    '2. Draft the result and check it against the rules below.',
    '3. Show it to the user and apply their corrections.',
    '',
  ];
  if (refs.length) lines.push('## Related skills', '', ...refs.map((q) => `- Use \`${q}\` where it applies.`), '');
  lines.push('## Example', '', '```bash', `# a typical run`, `claude "/${d.qualified} for the current branch"`, '```', '', '> Invented demo content — Clorbit shows your real SKILL.md here.');
  return lines.join('\n');
}

export function mockSkillDetail(id: string, r: Range, now = Date.now()): SkillDetail | null {
  const { defs, seeds } = build();
  const d = defs.find((x) => x.id === id);
  if (!d) return null;
  const u = usage(id, seeds.get(id)!, r, now);
  const n = days(r);
  const rr = rng(`series:${id}:${r.from}:${r.to}`);
  const series: { date: string; uses: number }[] = [];
  let left = u.uses;
  for (let i = n - 1; i >= 0 && left > 0; i--) {
    const k = i === 0 ? left : Math.min(left, rr.next() < 0.35 ? rr.int(1, 3) : 0);
    if (!k) continue;
    left -= k;
    const dt = new Date(new Date(`${r.to}T12:00:00`).getTime() - i * DAY);
    series.push({ date: `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`, uses: k });
  }
  return { ...d, ...u, refsIn: refsIn(defs, id), body: `---\nname: ${d.name}\ndescription: ${d.description}\n---\n${bodyOf(d)}`, truncated: false, series };
}

export function mockSkillFile(id: string, rel: string): SkillFileText | null {
  const d = build().defs.find((x) => x.id === id);
  if (!d || !d.files.some((f) => f.rel === rel)) return null;
  if (rel.endsWith('.png')) return { rel, binary: true };
  if (rel === 'SKILL.md') return { rel, text: mockSkillDetail(id, { from: '2026-01-01', to: '2026-01-14' })!.body };
  if (rel.endsWith('.sh')) return { rel, text: '#!/usr/bin/env bash\nset -euo pipefail\n# Invented demo script.\necho "checking…"\n' };
  return { rel, text: `# Examples for ${d.name}\n\nInvented demo examples.\n\n- A small change\n- A large change split into steps\n` };
}
