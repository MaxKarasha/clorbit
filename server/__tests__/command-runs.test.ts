// Slash-command runs: a user record that starts with <command-name>/x</command-name> counts as one run of x.
import { describe, expect, it } from 'vitest';
import { scanText } from '../scanner';

const id = { sessionId: 's-1', agentId: null, projectDir: 'p' };
const ts = '2026-11-20T10:00:00.000Z';
const lines = (...recs: object[]) => recs.map((r) => JSON.stringify(r)).join('\n');
const runs = (...recs: object[]) => {
  const s = scanText('/x.jsonl', id, lines(...recs), { knownPlugins: [] });
  const out: Record<string, number> = {};
  for (const b of Object.values(s.days)) for (const [k, n] of Object.entries(b.commandRuns ?? {})) out[k] = (out[k] ?? 0) + n;
  return out;
};
const user = (content: unknown, extra: object = {}) => ({ type: 'user', timestamp: ts, sessionId: 's-1', message: { role: 'user', content }, ...extra });

describe('slash-command runs', () => {
  it('counts a command record under the command name without the slash', () => {
    expect(runs(user('<command-name>/design-variants</command-name>\n            <command-message>design-variants</command-message>'))).toEqual({ 'design-variants': 1 });
  });
  it('counts the order Claude Code writes for skills: <command-message> first', () => {
    expect(runs(user('<command-message>clorbit:clorbit</command-message>\n<command-name>/clorbit:clorbit</command-name>\n<command-args>status</command-args>'))).toEqual({ 'clorbit:clorbit': 1 });
  });
  it('counts a command written as a text block', () => {
    expect(runs(user([{ type: 'text', text: '<command-message>x</command-message>\n<command-name>/design-variants</command-name>' }]))).toEqual({ 'design-variants': 1 });
  });
  it('does not count the skill-loading record (no slash) or a record without a timestamp', () => {
    expect(runs(user('<command-message>x</command-message>\n<command-name>x</command-name>\n<skill-format>true</skill-format>'))).toEqual({});
    expect(runs({ type: 'user', sessionId: 's-1', message: { role: 'user', content: '<command-name>/x</command-name>' } })).toEqual({});
  });
  it('keeps the plugin prefix', () => {
    expect(runs(user('<command-name>/clorbit:clorbit</command-name>'), user('  <command-name>/clorbit:clorbit</command-name>'))).toEqual({ 'clorbit:clorbit': 2 });
  });
  it('ignores tool results that contain the tag', () => {
    expect(runs(user([{ type: 'tool_result', tool_use_id: 't1', content: '<command-name>/x</command-name>' }]))).toEqual({});
  });
  it('ignores a mention that is not at the start of the prompt', () => {
    expect(runs(user('see <command-name>/x</command-name> above'))).toEqual({});
  });
  it('ignores meta records', () => {
    expect(runs(user('<command-name>/x</command-name>', { isMeta: true }))).toEqual({});
  });
});

describe('slash-command runs in analytics', async () => {
  const { default: os } = await import('node:os');
  const { default: path } = await import('node:path');
  const { Store } = await import('../store');
  const { usageIndex } = await import('../recommend');
  const { attribution } = await import('../analytics');
  const store = new Store(path.join(os.tmpdir(), 'clorbit-none'), null, { knownPlugins: [] });
  const day = new Date();
  const iso = day.toISOString();
  const today = (await import('../util')).localDate(day.getTime());
  const s = scanText('/p/-w/s-9.jsonl', { sessionId: 's-9', agentId: null, projectDir: '-w' }, lines(
    { type: 'attachment', attachment: { type: 'skill_listing', content: '- mine: my skill\n- other: never run' }, timestamp: iso },
    { type: 'user', timestamp: iso, sessionId: 's-9', message: { role: 'user', content: '<command-name>/mine</command-name>' } },
    { type: 'user', timestamp: iso, sessionId: 's-9', message: { role: 'user', content: '<command-name>/clear</command-name>' } },
  ), { knownPlugins: [] });
  (store as any).put(s);

  it('a skill run only as /x has a last use', () => {
    expect(usageIndex(store).skill.get('mine')).toBeGreaterThan(0);
    expect(usageIndex(store).skill.get('other')).toBeUndefined();
  });
  it('attribution counts runs of known skills as loads, and never built-ins', () => {
    const r = attribution(store, { from: today, to: today });
    const mine = r.skills.find((x) => x.key === 'mine');
    expect(mine?.extra?.loads).toBe(1);
    expect(r.skills.some((x) => x.key === 'clear')).toBe(false);
  });
});
