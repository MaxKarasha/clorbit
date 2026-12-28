import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { monthsAgo, normalizeSettings } from '../../shared/settings';
import { ClorbitDb } from '../db';
import { deriveWaits, HookLog } from '../hook-log';
import { TextSearch } from '../search';
import { SettingsStore } from '../settings';
import { Storage } from '../storage';
import { Store } from '../store';
import type { FileSummary } from '../types';
import { SUMMARY_VERSION } from '../types';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'clorbit-storage-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
const DAY = 86_400_000;
const NOW = new Date(2026, 5, 20, 12).getTime();
let n = 0;
const newDir = () => { const d = path.join(tmp, String(n++)); fs.mkdirSync(d); return d; };
const summary = (id: string, lastTs: number, agentId: string | null = null) => ({ v: SUMMARY_VERSION, path: `/p/${id}${agentId ?? ''}.jsonl`, sessionId: id, agentId, size: 1, mtimeMs: 1, offset: 1, firstTs: lastTs - 1000, lastTs, days: {}, startup: {}, skillsByPlugin: {}, mcpBlocks: {}, mcpSeen: [], pad: 'x'.repeat(2000) }) as unknown as FileSummary;

function setup() {
  const dir = newDir();
  const db = ClorbitDb.open(path.join(dir, 'clorbit.db'));
  db.upsertSummaries([
    { summary: summary('old', NOW - 400 * DAY), missingSince: 1 }, { summary: summary('old', NOW - 399 * DAY, 'a'), missingSince: 1 },
    { summary: summary('mixed', NOW - 400 * DAY), missingSince: 1 }, { summary: summary('mixed', NOW - 10 * DAY, 'b'), missingSince: 1 },
    { summary: summary('ondisk', NOW - 400 * DAY), missingSince: null }, { summary: summary('new', NOW - DAY), missingSince: 1 },
  ]);
  const store = new Store('/none', db, { knownPlugins: [] });
  store.loadCache();
  const hookLog = new HookLog(db);
  const search = new TextSearch(store, path.join(dir, 'search.db'));
  const settings = new SettingsStore(db);
  return { dir, db, store, hookLog, search, settings, storage: new Storage({ db, store, hookLog, settings, search, dir }) };
}

describe('retention of hook events', () => {
  it('drops old tool events but keeps how each wait ended, so waits stay the same', async () => {
    const { db, hookLog } = setup();
    const at = NOW - 40 * DAY;
    const ev = (dt: number, hook_event_name: string, extra: object = {}) => hookLog.record({ hook_event_name, session_id: 'S', ...extra }, at + dt * 1000);
    ev(0, 'UserPromptSubmit');
    for (let i = 1; i <= 50; i++) ev(i, i % 2 ? 'PreToolUse' : 'PostToolUse', { tool_name: 'Read', tool_use_id: `r${i >> 1}`, tool_input: { file_path: '/a' } });
    ev(60, 'PreToolUse', { tool_name: 'Bash', tool_use_id: 'b1', tool_input: { command: 'pnpm test' } });
    ev(61, 'PermissionRequest', { tool_name: 'Bash', tool_input: { command: 'pnpm test' } });
    ev(121, 'PostToolUse', { tool_name: 'Bash', tool_use_id: 'b1', tool_input: { command: 'pnpm test' } });
    ev(400, 'Stop');
    hookLog.record({ hook_event_name: 'PostToolUse', session_id: 'T', tool_name: 'Read' }, NOW - DAY);
    hookLog.record({ hook_event_name: 'Stop', session_id: 'T' }, NOW - 95 * DAY);
    hookLog.flush();
    const waits = () => deriveWaits(hookLog.waitEvents(NOW - 60 * DAY, NOW));
    const perms = () => hookLog.permissionEvents(NOW - 60 * DAY, NOW).filter((e) => e.tool === 'Bash' && e.event !== 'PreToolUse').map((e) => [e.event, e.command]);
    const before = { w: waits(), p: perms() };
    expect(before.w).toMatchObject([{ end: at + 121_000, tool: 'Bash' }]);
    expect(await hookLog.clean(14, NOW)).toBe(52); // 50 Read + the Bash PreToolUse + the 95-day-old Stop
    expect({ w: waits(), p: perms() }).toEqual(before);
    expect(await hookLog.clean(14, NOW)).toBe(0);
    expect(db.stats().rows.hookEvents).toBe(5);
    db.close();
  });

  it('cuts payloads written by older versions down once', async () => {
    const { db, hookLog } = setup();
    const ins = db.db.prepare("INSERT INTO hook_events(ts, session_id, event, tool, payload_json) VALUES(?, 'S', 'PostToolUse', 'Bash', ?)");
    ins.run(NOW, JSON.stringify({ tool_use_id: 't', cwd: '/w', tool_response_chars: 5, prompt: 'p'.repeat(900), tool_input: { command: 'ls', description: 'd' } }));
    ins.run(NOW, 'not json');
    await hookLog.clean(14, NOW);
    const rows = (db.db.prepare('SELECT payload_json AS p FROM hook_events ORDER BY id').all() as { p: string }[]).map((r) => r.p);
    expect(JSON.parse(rows[0])).toEqual({ tool_use_id: 't', cwd: '/w', tool_input: { command: 'ls' } });
    expect(rows[1]).toBe('not json');
    db.close();
  });
});

describe('history', () => {
  it('offers and deletes only whole archived sessions older than the period, on what the user saw', async () => {
    const { db, store, storage } = setup();
    const year = storage.report(NOW).older.find((o) => o.months === 12)!;
    expect(year).toMatchObject({ sessions: 1 });
    expect(year.frees).toBeGreaterThan(4000);
    expect(await storage.clean({ action: 'history', before: year.before, sessions: 2 }, NOW)).toMatchObject({ ok: false, error: 'changed' });
    expect(store.files.size).toBe(6);
    expect(await storage.clean({ action: 'history', before: year.before, sessions: 1 }, NOW)).toMatchObject({ ok: true, removed: 1 });
    expect([...store.bySession.keys()].sort()).toEqual(['mixed', 'new', 'ondisk']);
    expect(db.stats().rows.fileSummaries).toBe(4);
    expect(storage.report(NOW).older.find((o) => o.months === 12)!.sessions).toBe(0);
    db.close();
  });

  it('retention never touches it', async () => {
    const { db, store, storage } = setup();
    await storage.retain(NOW);
    expect(store.files.size).toBe(6);
    expect(db.stats().rows.fileSummaries).toBe(6);
    db.close();
  });
});

describe('disk space', () => {
  it('a database from before 0.13 is rewritten once, later deletions shrink the file', async () => {
    const file = path.join(newDir(), 'clorbit.db');
    const { DatabaseSync } = await import('node:sqlite');
    const raw = new DatabaseSync(file);
    raw.exec('PRAGMA auto_vacuum = NONE; VACUUM; CREATE TABLE pad (x); PRAGMA journal_mode = WAL;');
    raw.close();
    const db = ClorbitDb.open(file);
    const fill = () => db.tx(() => { const st = db.stmt('INSERT INTO pad VALUES (?)'); for (let i = 0; i < 3000; i++) st.run('y'.repeat(1000)); });
    fill();
    db.db.exec('DELETE FROM pad');
    await db.reclaim(() => 0); // no room for the copy: left alone
    expect((db.db.prepare('PRAGMA auto_vacuum').get() as { auto_vacuum: number }).auto_vacuum).toBe(0);
    await db.reclaim();
    expect(db.diskBytes()).toBeLessThan(200_000);
    fill();
    db.db.exec('DELETE FROM pad; PRAGMA wal_checkpoint(TRUNCATE);');
    expect(db.diskBytes()).toBeGreaterThan(3_000_000);
    await db.reclaim();
    expect(db.diskBytes()).toBeLessThan(200_000);
    expect((db.db.prepare('PRAGMA integrity_check').get() as { integrity_check: string }).integrity_check).toBe('ok');
    db.close();
  });
});

it('monthsAgo: the same day, or the last one of a shorter month', () => {
  expect(monthsAgo(3, new Date(2026, 4, 31, 9).getTime())).toBe(new Date(2026, 1, 28).getTime());
  expect(monthsAgo(12, NOW)).toBe(new Date(2025, 5, 20).getTime());
});

it('settings: only offered periods are accepted', () => {
  expect(normalizeSettings({ storage: { toolDays: 1, snoozedMb: -5 } }).storage).toEqual({ toolDays: 14, snoozedMb: 0 });
  expect(normalizeSettings({ storage: { toolDays: 30, snoozedMb: 612.4 } }).storage).toEqual({ toolDays: 30, snoozedMb: 612 });
});
