import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { resumeCommand, shellQuote } from '../../shared/resume';
import { cleanText, ftsQuery, MARK, SearchIndex, type IndexFile } from '../search-index';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'clorbit-search-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const T0 = Date.UTC(2026, 0, 1);
const at = (n: number) => new Date(T0 + n * 60_000).toISOString();
const prompt = (n: number, text: string) => ({ type: 'user', timestamp: at(n), message: { role: 'user', content: text } });
const answer = (n: number, text: string) => ({ type: 'assistant', timestamp: at(n), message: { model: 'claude-opus-5-5', content: [{ type: 'text', text }, { type: 'tool_use', id: 't', name: 'Bash', input: { command: 'secretcommand' } }] } });
const result = (n: number, text: string) => ({ type: 'user', timestamp: at(n), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't', content: text }] } });
let n = 0;
let dir = '';
function write(name: string, lines: object[], append = false): IndexFile {
  const file = path.join(dir, `${name}.jsonl`);
  const body = lines.map((l) => JSON.stringify(l)).join('\n') + '\n';
  if (append) fs.appendFileSync(file, body); else fs.writeFileSync(file, body);
  return { path: file, sessionId: name, agentId: null, size: fs.statSync(file).size };
}
beforeEach(() => { dir = path.join(tmp, String(n++)); fs.mkdirSync(dir); });

describe('SearchIndex', () => {
  it('finds prompts and answers, not tool calls or results', async () => {
    const ix = new SearchIndex(':memory:');
    await ix.sync([write('a', [prompt(1, 'Fix the login redirect'), answer(2, 'The redirect loop is gone'), result(3, 'hugeoutput redirect')])]);
    const [h] = ix.query('redirect');
    expect(h).toMatchObject({ sessionId: 'a', count: 2, role: 'assistant', ts: T0 + 120_000 });
    expect(h.snippet).toContain(`${MARK.open}redirect${MARK.close}`);
    expect(ix.query('hugeoutput')).toEqual([]);
    expect(ix.query('secretcommand')).toEqual([]);
  });

  it('every word is needed, each as a prefix, in any case and script', async () => {
    const ix = new SearchIndex(':memory:');
    await ix.sync([write('a', [prompt(1, 'Запусти міграцію бази, потім pnpm db:migrate')]), write('b', [prompt(5, 'міграція меню')])]);
    expect(ix.query('МІГРАЦ').map((h) => h.sessionId)).toEqual(['b', 'a']);
    expect(ix.query('міграц баз').map((h) => h.sessionId)).toEqual(['a']);
    expect(ix.query('db:mig').map((h) => h.sessionId)).toEqual(['a']);
  });

  it('query syntax in the words is harmless', async () => {
    const ix = new SearchIndex(':memory:');
    await ix.sync([write('a', [prompt(1, 'say "hello" OR bye')])]);
    for (const q of ['"', '*', 'a AND (', 'NEAR(', '-', '   ']) expect(() => ix.query(q)).not.toThrow();
    expect(ix.query('"hello" OR')).toHaveLength(1);
    expect(ftsQuery('  -- ')).toBeNull();
  });

  it('a second sync reads only what was added; an unchanged file is not read again', async () => {
    const ix = new SearchIndex(path.join(dir, 'ix.db'));
    const a = write('a', [prompt(1, 'alpha')]);
    await ix.sync([a]);
    const seen: number[] = [];
    await ix.sync([a], (_d, total) => seen.push(total));
    expect(seen).toEqual([0]);
    await ix.sync([write('a', [prompt(2, 'beta')], true)]);
    expect(ix.query('alpha')[0].count).toBe(1);
    expect(ix.query('beta')).toHaveLength(1);
    ix.close();
    const again = new SearchIndex(path.join(dir, 'ix.db'));
    expect(again.query('beta')).toHaveLength(1);
    expect(fs.statSync(path.join(dir, 'ix.db')).mode & 0o077).toBe(0);
    again.close();
  });

  it('forgets transcripts that are gone or were replaced', async () => {
    const ix = new SearchIndex(':memory:');
    const a = write('a', [prompt(1, 'alpha alpha alpha alpha')]);
    const b = write('b', [prompt(1, 'alpha')]);
    await ix.sync([a, b]);
    await ix.sync([write('a', [prompt(1, 'x')])]);
    expect(ix.query('alpha')).toEqual([]);
    expect(ix.query('x')).toHaveLength(1);
  });
});

it('cleanText drops what Claude Code wraps around a prompt', () => {
  expect(cleanText('<system-reminder>noise</system-reminder>Do  it\n now')).toBe('Do it now');
  expect(cleanText('<command-message>ship</command-message><command-name>/ship</command-name><command-args>now</command-args>')).toBe('/ship now');
});

it('the resume command survives any folder name', () => {
  expect(resumeCommand('/work/app', 'id-1')).toBe('cd /work/app && claude --resume id-1');
  expect(resumeCommand("/work/0. It's $HOME", 'id-1')).toBe("cd '/work/0. It'\\''s $HOME' && claude --resume id-1");
  expect(resumeCommand(null, 'id-1')).toBe('claude --resume id-1');
  expect(shellQuote('~x')).toBe("'~x'");
});
