// The HTTP surface of the server: status codes, guards of the writing routes and the routes' order,
// against a real server over an empty-ish synthetic Claude dir.
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '..', '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'clorbit-routes-'));
const claude = path.join(tmp, 'claude');
const SID = 'abcdabcd-0000-0000-0000-000000000001';
let server: ChildProcess | null = null;
let base = '';

const freePort = () => new Promise<number>((resolve, reject) => {
  const s = net.createServer();
  s.once('error', reject);
  s.listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => resolve(p)); });
});

const JSON_TYPE = { 'content-type': 'application/json' };
const req = (p: string, init?: RequestInit) => fetch(base + p, init);
const status = async (p: string, init?: RequestInit) => (await req(p, init)).status;
const post = (body: string, headers: Record<string, string> = JSON_TYPE): RequestInit => ({ method: 'POST', body, headers });

beforeAll(async () => {
  const dir = path.join(claude, 'projects', '-work-app');
  fs.mkdirSync(dir, { recursive: true });
  const ts = new Date(Date.now() - 3_600_000).toISOString();
  fs.writeFileSync(path.join(dir, `${SID}.jsonl`), [
    { type: 'user', timestamp: ts, sessionId: SID, cwd: '/work/app', message: { role: 'user', content: 'hello' } },
    { type: 'assistant', requestId: 'r1', timestamp: ts, sessionId: SID, cwd: '/work/app', message: { model: 'claude-opus-5-5', id: 'm1', stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 7, cache_creation_input_tokens: 3 }, content: [{ type: 'text', text: 'hi' }] } },
  ].map((l) => JSON.stringify(l)).join('\n') + '\n');
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    cwd: root,
    stdio: 'ignore',
    env: {
      ...process.env,
      CLORBIT_PORT: String(port), CLORBIT_CLAUDE_DIR: claude, CLORBIT_DATA_DIR: path.join(tmp, 'data'), CLORBIT_COWORK_DIR: 'off',
      CLORBIT_STATUSLINE_FILE: path.join(tmp, 'statusline.json'), CLORBIT_CLAUDE_JSON: path.join(tmp, 'claude.json'), CLORBIT_SERVE_WEB: '0',
    },
  });
  const end = Date.now() + 15_000;
  for (;;) {
    try { if (((await (await req('/api/live')).json()) as { scan: { done: boolean } }).scan.done) break; } catch { /* not up yet */ }
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 100));
  }
}, 30_000);

afterAll(() => {
  server?.kill('SIGTERM');
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('reading routes', () => {
  it.each([
    '/api/health', '/api/live', '/api/settings', '/api/about', '/api/events/recent', '/api/analytics/overview',
    '/api/analytics/attribution', '/api/analytics/sessions', '/api/skills', '/api/insights', '/api/insights/applied', '/api/procs', '/api/storage',
    '/api/limits/history', '/api/limits/forecast', '/api/debug/scan', '/api/debug/db',
    `/api/session/${SID}`, `/api/session/${SID}/replay`, `/api/session/${SID}/agent/main/changes`,
  ])('GET %s → 200 JSON, never cached', async (p) => {
    const r = await req(p);
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toContain('application/json');
    expect(r.headers.get('cache-control')).toBe('no-store');
    await r.json();
  });

  it('session routes: a bad id is 400, an unknown one 404', async () => {
    for (const tail of ['', '/replay', '/agent/main/changes']) {
      expect(await status(`/api/session/bad${tail}`)).toBe(400);
      expect(await status(`/api/session/ffffffff-0000-0000-0000-000000000000${tail}`)).toBe(404);
    }
    expect(await status(`/api/session/${SID}/nope`)).toBe(400);
    expect(await status(`/api/session/${SID}/agent/a.b/changes`)).toBe(400);
    expect(await status('/api/insights?session=bad')).toBe(400);
  });

  it('session detail and replay count the same usage', async () => {
    const d = (await (await req(`/api/session/${SID}`)).json()) as { tokensSeries: { total: number; context: number }[] };
    expect(d.tokensSeries).toMatchObject([{ total: 25, context: 20 }]);
    const r = (await (await req(`/api/session/${SID}/replay`)).json()) as { events: { kind: string }[] };
    expect(r.events.find((e) => e.kind === 'tokens')).toMatchObject({ t: [10, 5, 7, 3], context: 20 });
  });

  it('search: titles and projects at once, the text of conversations through the worker', async () => {
    const meta = (await (await req('/api/search?q=app')).json()) as { sessions: { sessionId: string; resumable: boolean }[] };
    expect(meta.sessions).toMatchObject([{ sessionId: SID, resumable: true }]);
    expect(((await (await req('/api/search?q=zzz')).json()) as { sessions: unknown[] }).sessions).toEqual([]);
    let hits: { sessionId: string }[] = [];
    for (let i = 0; i < 40 && !hits.length; i++) {
      hits = ((await (await req('/api/search/text?q=hell')).json()) as { hits: { sessionId: string }[] }).hits;
      if (!hits.length) await new Promise((r) => setTimeout(r, 50));
    }
    expect(hits).toMatchObject([{ sessionId: SID }]);
  });

  it('since: sessions active after a moment, and nothing for a later one', async () => {
    const at = async (ts: number) => (await (await req(`/api/since?ts=${ts}`)).json()) as { sessionsTotal: number; tokens: number; sessions: { sessionId: string }[] };
    expect(await at(Date.now() - 2 * 3_600_000)).toMatchObject({ sessionsTotal: 1, tokens: 25, sessions: [{ sessionId: SID }] });
    expect(await at(Date.now())).toMatchObject({ sessionsTotal: 0, tokens: 0 });
  });

  it('unknown skills and routes are 404, other methods 405', async () => {
    expect(await status('/api/skills/nope')).toBe(404);
    expect(await status('/api/skills/nope/file?rel=a')).toBe(404);
    expect(await status('/api/skills/%E0%A4%A')).toBe(400);
    expect(await status('/api/nope')).toBe(404);
    expect(await status('/api/hook')).toBe(404);
    expect(await status('/')).toBe(404);
    expect(await status('/api/live', { method: 'HEAD' })).toBe(200);
    expect(await status('/api/live', { method: 'DELETE' })).toBe(405);
    expect(await status('/api/live', post('{}'))).toBe(405);
  });

  it('a malformed request target is 400 and does not take the server down', async () => {
    const { port } = new URL(base);
    const code = await new Promise<number | undefined>((resolve, reject) => {
      http.get({ host: '127.0.0.1', port, path: '//' }, (r) => { r.resume(); resolve(r.statusCode); }).on('error', reject);
    });
    expect(code).toBe(400);
    expect(await status('/api/session/%E0%A4%A')).toBe(400);
    expect(await status('/api/health')).toBe(200);
  });

  it('answers only requests addressed to a local name (DNS rebinding)', async () => {
    const { port } = new URL(base);
    const as = (host: string) => new Promise<number | undefined>((resolve, reject) => {
      http.get({ host: '127.0.0.1', port, path: '/api/live', headers: { host } }, (r) => { r.resume(); resolve(r.statusCode); }).on('error', reject);
    });
    for (const h of [`127.0.0.1:${port}`, `localhost:${port}`, 'localhost', `[::1]:${port}`]) expect(await as(h)).toBe(200);
    for (const h of ['evil.example', `evil.example:${port}`, 'localhost.evil.example']) expect(await as(h)).toBe(403);
  });

  it('the event stream opens as SSE', async () => {
    const ac = new AbortController();
    const r = await req('/api/events', { signal: ac.signal });
    expect(r.headers.get('content-type')).toContain('text/event-stream');
    ac.abort();
  });
});

describe('writing routes', () => {
  const guarded: [string, string][] = [
    ['PUT', '/api/settings'], ['POST', `/api/session/${SID}/terminal`], ['POST', '/api/skills/x/open'], ['POST', '/api/procs/stop'], ['POST', '/api/storage/clean'],
  ];

  it.each(guarded)('%s %s: a local page only, JSON only', async (method, p) => {
    expect(await status(p, { method, body: '{}', headers: { ...JSON_TYPE, origin: 'https://evil.example' } })).toBe(403);
    expect(await status(p, { method, body: '{}', headers: { 'content-type': 'text/plain' } })).toBe(415);
  });

  it('a test notification needs a local page', async () => {
    expect(await status('/api/notify/test', post('{}', { origin: 'https://evil.example' }))).toBe(403);
  });

  it('bad bodies are 400', async () => {
    expect(await status('/api/settings', { method: 'PUT', body: '{', headers: JSON_TYPE })).toBe(400);
    expect(await status('/api/skills/x/open', post('{'))).toBe(400);
    expect(await status('/api/procs/stop', post('{'))).toBe(400);
    expect(await status('/api/procs/stop', post('{"pid":1,"start":1,"pids":[1]}'))).toBe(400);
  });

  it('storage cleanup: only known actions, and history only for the offered periods', async () => {
    for (const b of ['{', '{}', '{"action":"all"}', '{"action":"history"}', `{"action":"history","before":${Date.now()},"sessions":1}`]) expect(await status('/api/storage/clean', post(b))).toBe(400);
    const { older } = (await (await req('/api/storage')).json()) as { older: { before: number }[] };
    const r = await req('/api/storage/clean', post(JSON.stringify({ action: 'history', before: older[0].before, sessions: 1 })));
    expect(await r.json()).toMatchObject({ ok: false, error: 'changed' });
  });

  it('settings are saved; unknown targets are refused', async () => {
    const r = await req('/api/settings', { method: 'PUT', body: '{"interface":{"autoTour":true}}', headers: { ...JSON_TYPE, origin: base } });
    expect(((await r.json()) as { interface: { autoTour: boolean } }).interface.autoTour).toBe(true);
    expect(await status('/api/skills/nope/open', post('{}'))).toBe(404);
    expect(await status('/api/session/bad/terminal', post('{}'))).toBe(400);
    expect(await (await req(`/api/session/${SID}/terminal`, post('{}'))).json()).toMatchObject({ ok: false, error: 'not-live' });
  });

  it('hook events are accepted, whatever the body', async () => {
    expect(await status('/api/hook', post('not json'))).toBe(200);
    expect(await status('/api/hook', post(JSON.stringify({ hook_event_name: 'Stop', session_id: SID })))).toBe(200);
  });
});
