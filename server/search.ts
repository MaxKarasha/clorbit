// GET /api/search and /api/search/text. Titles, projects and skills are matched in memory; the text of conversations by
// a worker that starts with the first search and stops when nobody has searched for a while, so an idle Clorbit
// pays nothing for it.
import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import type { SearchHit, SearchReport, SearchSession, SearchTextReport } from '../shared/api.ts';
import { sessionKind } from '../shared/automation';
import { BUNDLED, DATA_DIR } from './config';
import type { IndexFile } from './search-index';
import { knownSkills } from './skills';
import type { Store } from './store';
import { autoTitle, sessionTitle } from './titles';
import type { FileSummary } from './types';
import { projectOf } from './util';

const IDLE_MS = 5 * 60_000;
const MAX_SESSIONS = 12;
const MAX_SKILLS = 6;

function card(store: Store, m: FileSummary, lastTs: number): SearchSession {
  return {
    sessionId: m.sessionId, title: sessionTitle(m), project: projectOf(m.cwd, m.projectDir), cwd: m.cwd ?? null,
    startedAt: m.firstTs, lastTs,
    resumable: !store.isMissing(m.path) && !store.isCowork(m.path),
  };
}

/** Sessions by title, project or id, and skills by name; without words — the latest interactive sessions. */
export function searchMeta(store: Store, q: string): SearchReport {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const found: { m: FileSummary; last: number }[] = [];
  for (const m of store.files.values()) {
    if (m.agentId !== null || !m.lastTs) continue;
    if (words.length) {
      const hay = `${sessionTitle(m) ?? ''} ${autoTitle(m) ?? ''} ${projectOf(m.cwd, m.projectDir)} ${m.sessionId}`.toLowerCase();
      if (!words.every((w) => hay.includes(w))) continue;
    } else if (sessionKind({ entrypoint: m.entrypoint, promptOrigin: m.promptOrigin }) === 'automated') continue;
    found.push({ m, last: m.lastTs });
  }
  found.sort((a, b) => b.last - a.last);
  const skills = words.length
    ? knownSkills(store).filter((s) => words.every((w) => s.qualified.toLowerCase().includes(w))).slice(0, MAX_SKILLS)
      .map((s) => ({ id: s.id, name: s.qualified, group: s.source.label }))
    : [];
  return { sessions: found.slice(0, MAX_SESSIONS).map((x) => card(store, x.m, x.last)), sessionsTotal: found.length, skills };
}

export class TextSearch {
  private worker: Worker | null = null;
  private calls = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  private seq = 0;
  private syncing = false;
  private syncedVersion = -1;
  private progress: { done: number; total: number } | null = null;
  private idle: NodeJS.Timeout | null = null;

  constructor(private store: Store, private file = path.join(DATA_DIR, 'search.db')) {}

  private start(): Worker {
    if (this.worker) return this.worker;
    // In the single-file bundle the worker is the bundle itself (server/bundle.ts picks the role).
    const w = new Worker(BUNDLED ? new URL(import.meta.url) : new URL('./search-worker.ts', import.meta.url), { workerData: { role: 'search', file: this.file } });
    w.unref();
    w.on('message', (m: any) => {
      if (m.progress) { this.progress = m.progress; return; }
      const c = this.calls.get(m.id);
      this.calls.delete(m.id);
      if (m.error) c?.reject(new Error(m.error)); else c?.resolve(m.result);
    });
    const down = (e: Error) => {
      if (this.worker !== w) return;
      this.worker = null;
      for (const c of this.calls.values()) c.reject(e);
      this.calls.clear();
    };
    w.on('error', down);
    w.on('exit', () => down(new Error('the search worker stopped')));
    return (this.worker = w);
  }

  private call<T>(msg: object): Promise<T> {
    const w = this.start();
    return new Promise<T>((resolve, reject) => {
      const id = ++this.seq;
      this.calls.set(id, { resolve, reject });
      w.postMessage({ id, ...msg });
    });
  }

  /** Reads what is new in the transcripts, one run at a time; a failed run is tried again with the next search. */
  private sync() {
    if (this.syncing || !this.store.scanDone || this.syncedVersion === this.store.version) return;
    const version = this.store.version;
    const files: IndexFile[] = [...this.store.files.values()].filter((f) => !this.store.isMissing(f.path))
      .sort((a, b) => b.lastTs - a.lastTs)
      .map((f) => ({ path: f.path, sessionId: f.sessionId, agentId: f.agentId, size: f.size }));
    this.syncing = true;
    this.progress = null;
    this.call({ sync: files })
      .then(() => { this.syncedVersion = version; })
      .catch((e: Error) => console.error('[clorbit] search index:', e.message))
      .finally(() => { this.syncing = false; this.progress = null; });
  }

  async query(q: string): Promise<SearchTextReport> {
    if (this.idle) clearTimeout(this.idle);
    this.idle = setTimeout(() => this.stop(), IDLE_MS);
    this.idle.unref();
    this.sync();
    const hits = await this.call<SearchHit[]>({ q });
    const out: SearchTextReport = { hits: [], indexing: null };
    for (const h of hits) {
      const m = this.store.mainOf(h.sessionId) ?? this.store.sessionFiles(h.sessionId)[0];
      if (m) out.hits.push({ ...h, session: card(this.store, m, m.lastTs) });
    }
    // A sync of a few grown files is over in milliseconds: only a real build is worth telling about.
    const p = this.progress as { done: number; total: number } | null;
    if (!this.store.scanDone) out.indexing = { done: 0, total: 0 };
    else if (this.syncing && p && p.total > 20) out.indexing = p;
    return out;
  }

  /** Bytes of the index on disk. */
  bytes(): number {
    return ['', '-wal', '-shm'].reduce((n, x) => { try { return n + fs.statSync(this.file + x).size; } catch { return n; } }, 0);
  }

  /** Deletes the index; the next search builds it again. */
  async clear(): Promise<void> {
    const w = this.worker;
    this.worker = null;
    this.syncing = false;
    this.syncedVersion = -1;
    for (const c of this.calls.values()) c.reject(new Error('the search index was deleted'));
    this.calls.clear();
    await w?.terminate();
    for (const x of ['', '-wal', '-shm']) fs.rmSync(this.file + x, { force: true });
  }

  stop() {
    if (this.idle) clearTimeout(this.idle);
    this.idle = null;
    if (this.syncing) return void (this.idle = setTimeout(() => this.stop(), IDLE_MS)).unref();
    const w = this.worker;
    this.worker = null;
    this.syncedVersion = -1;
    void w?.terminate();
  }
}
