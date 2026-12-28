// How much disk Clorbit uses, what takes it, and the ways to free it. Only the retention of hook events runs by itself;
// history and the search index are deleted only on the user's confirmed request.
import fs from 'node:fs';
import type { StorageAction, StorageReport, StorageResult, StorageState } from '../shared/api.ts';
import { HISTORY_MONTHS, monthsAgo, STORAGE_RESNOOZE_MB, STORAGE_WARN_MB, TOOL_DAYS } from '../shared/settings';
import { env } from './config';
import type { ClorbitDb } from './db';
import type { HookLog } from './hook-log';
import type { TextSearch } from './search';
import type { SettingsStore } from './settings';
import type { Store } from './store';

const DAY_MS = 86_400_000;
const MB = 1024 * 1024;
const STATE_TTL_MS = 60_000;
const WARN_MB = Number(env('STORAGE_WARN_MB')) || STORAGE_WARN_MB;
/** Index entries and column overhead of one hook event, on top of its payload. */
const ROW_OVERHEAD = 230;
const TOOL_EVENTS = "('PreToolUse', 'PostToolUse', 'PostToolUseFailure')";

export class Storage {
  /** No warning before the first cleanup of this run: it may be all that is needed. */
  private retained = false;
  private state: { at: number; v: StorageState } | null = null;
  private timer: NodeJS.Timeout | null = null;
  private first: NodeJS.Timeout | null = null;

  constructor(private d: { db: ClorbitDb | null; store: Store; hookLog: HookLog; settings: SettingsStore; search: TextSearch; dir: string }) {}

  /** Retention: a minute after the start (which has better things to do), then daily. */
  start() {
    const run = () => void this.retain();
    this.first = setTimeout(run, 60_000);
    this.timer = setInterval(run, DAY_MS);
    this.first.unref();
    this.timer.unref();
  }

  stop() {
    if (this.first) clearTimeout(this.first);
    if (this.timer) clearInterval(this.timer);
  }

  async retain(now = Date.now()): Promise<number> {
    const n = await this.d.hookLog.clean(this.d.settings.get().storage.toolDays, now);
    await this.reclaim();
    this.retained = true;
    if (n) console.log(`[clorbit] removed ${n} old hook events`);
    return n;
  }

  private async reclaim() {
    try {
      await this.d.db?.reclaim(() => { const s = fs.statfsSync(this.d.dir); return s.bavail * s.bsize; });
    } catch (e) { console.error('[clorbit] could not shrink the database:', (e as Error).message); }
    this.state = null;
  }

  private bytes(): number { return (this.d.db?.diskBytes() ?? 0) + this.d.search.bytes(); }

  /** For every live snapshot: cheap, and looked up once a minute. */
  current(now = Date.now()): StorageState {
    const snoozed = this.d.settings.get().storage.snoozedMb;
    if (!this.state || now - this.state.at > STATE_TTL_MS) this.state = { at: now, v: { bytes: this.bytes(), warn: false } };
    const mb = this.state.v.bytes / MB;
    return { bytes: this.state.v.bytes, warn: this.retained && mb >= WARN_MB && (!snoozed || mb >= snoozed + STORAGE_RESNOOZE_MB) };
  }

  /** Archived sessions whose every file was last active before `before`. */
  private oldSessions(before: number): { paths: string[]; sessions: number } {
    const { store } = this.d;
    const paths: string[] = [];
    let sessions = 0;
    for (const set of store.bySession.values()) {
      const files = [...set];
      if (!files.length || !files.every((p) => store.isMissing(p) && (store.files.get(p)?.lastTs ?? Infinity) < before)) continue;
      paths.push(...files);
      sessions++;
    }
    return { paths, sessions };
  }

  report(now = Date.now()): StorageReport {
    const { db, store, search, settings } = this.d;
    const one = (sql: string, ...a: number[]) => db!.stmt(sql).get(...a) as Record<string, number | null>;
    let oldest = 0;
    for (const f of store.files.values()) if (f.firstTs && (!oldest || f.firstTs < oldest)) oldest = f.firstTs;
    const out: StorageReport = {
      bytes: this.bytes(), warnBytes: WARN_MB * MB, toolDays: settings.get().storage.toolDays,
      events: { bytes: 0, rows: 0 }, history: { bytes: 0, sessions: store.bySession.size, from: oldest || null }, search: { bytes: search.bytes() },
      tools: [], older: [],
    };
    if (!db) return out;
    this.d.hookLog.flush();
    // Reading every payload to add up its length would take seconds: a sample of the newest ones is enough.
    const avg = (one('SELECT AVG(length(payload_json)) AS n FROM (SELECT payload_json FROM hook_events ORDER BY id DESC LIMIT 500)').n ?? 0) + ROW_OVERHEAD;
    const rows = one('SELECT COUNT(*) AS n FROM hook_events').n ?? 0;
    out.events = { rows, bytes: Math.round(rows * avg) };
    for (const days of TOOL_DAYS) {
      const n = one(`SELECT COUNT(*) AS n FROM hook_events WHERE ts < ? AND event IN ${TOOL_EVENTS}`, now - days * DAY_MS).n ?? 0;
      out.tools.push({ days, frees: Math.round(n * avg) });
    }
    const size = new Map((db.stmt('SELECT path, length(summary_json) AS n FROM file_summaries').all() as { path: string; n: number }[]).map((r) => [r.path, r.n]));
    out.history.bytes = [...size.values()].reduce((a, b) => a + b, 0);
    for (const months of HISTORY_MONTHS) {
      const before = monthsAgo(months, now);
      const { paths, sessions } = this.oldSessions(before);
      out.older.push({ months, before, sessions, frees: paths.reduce((a, p) => a + (size.get(p) ?? 0), 0) });
    }
    return out;
  }

  /** A confirmed cleanup. For history the client sends what it showed: if that has changed, nothing is deleted. */
  async clean(a: StorageAction, now = Date.now()): Promise<StorageResult> {
    const before = this.bytes();
    let removed = 0;
    if (a.action === 'events') removed = await this.d.hookLog.clean(this.d.settings.get().storage.toolDays, now);
    else if (a.action === 'search') await this.d.search.clear();
    else {
      const old = this.oldSessions(a.before);
      if (old.sessions !== a.sessions) return { ok: false, removed: 0, freed: 0, error: 'changed' };
      this.d.store.forget(old.paths);
      removed = old.sessions;
    }
    await this.reclaim();
    return { ok: true, removed, freed: Math.max(0, before - this.bytes()) };
  }
}
