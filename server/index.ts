// Clorbit HTTP server: REST + SSE, bound to 127.0.0.1 only. Wires the services together; the routes are in routes.ts.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AboutInfo } from '../shared/api';
import { CACHE_DIR, COWORK_DIR, DATA_DIR, DB_FILE, HOST, PORT, PROJECTS_DIR, VERSION, env, hookPluginEnabled, knownPlugins, migrateLegacyDb } from './config';
import { ClorbitDb } from './db';
import { detectEditors } from './editor';
import { HookLog } from './hook-log';
import { Hooks } from './hooks';
import { localizeEvent, type Lang, type ServerEvent } from './i18n';
import { LimitsForecaster } from './limits-forecast';
import { LimitsLog } from './limits-log';
import { Live, readLimits } from './live';
import { ServerNotifications, SystemNotifier } from './notifier';
import { readPlan } from './plan';
import { ProcsScanner } from './procs';
import { RecentEvents } from './recent-events';
import { createHandler } from './routes';
import { TextSearch } from './search';
import { SettingsStore } from './settings';
import { Storage } from './storage';
import { Store } from './store';
import { TerminalLocator } from './terminal';
import { setSessionNames } from './titles';

const t0 = Date.now();
const migratedFrom = migrateLegacyDb();
if (migratedFrom) console.log(`[clorbit] copied the database from ${migratedFrom} to ${DB_FILE} (one-time migration; the old file is left untouched)`);
// SQLite is the persistence layer; if it cannot be opened, the server still runs in memory only.
let db: ClorbitDb | null = null;
try { db = ClorbitDb.open(DB_FILE); } catch (e) {
  console.error(`[clorbit] could not open ${DB_FILE}, running without persistence:`, (e as Error).message);
}
const store = new Store(PROJECTS_DIR, db, { knownPlugins: knownPlugins() }, COWORK_DIR);
store.loadCache(CACHE_DIR);
if (store.persist.imported) console.log(`[clorbit] imported ${store.persist.imported.count} summaries from ${store.persist.imported.file}`);
const hooks = new Hooks();
const hookLog = new HookLog(db);
const limitsLog = new LimitsLog(db, () => readLimits().limits);
const live = new Live(store, hooks);
const forecaster = new LimitsForecaster((from, to) => limitsLog.history(from, to), () => store.files.values());
live.forecast = (limits, now) => forecaster.get(limits, now);
const settings = new SettingsStore(db);
// Names given to sessions in Clorbit replace their titles everywhere on the server.
setSessionNames(settings.get().sessionNames);
settings.on('change', (s: { sessionNames: Record<string, string> }) => setSessionNames(s.sessionNames));
const terminals = new TerminalLocator();
// A pid can be reused by a later session: the cache key includes when the session started.
const termKey = (pid: { pid: number; startedAt: number | null }) => `${pid.pid}:${pid.startedAt ?? ''}`;
live.terminalOf = (pid) => terminals.describe(pid.pid, settings.get().terminal.app, termKey(pid));
// Processes started by sessions. Listing is passive; a stop happens only for the user's confirmed request.
let projectsCache: { at: number; map: Map<string, string> } | null = null;
const procs = new ProcsScanner({
  dataDir: DATA_DIR,
  live: () => live.snapshot('en').sessions
    .filter((s) => s.alive && s.pid != null && s.source !== 'cowork')
    .map((s) => ({ pid: s.pid!, id: s.sessionId, title: s.title, project: s.project })),
  projects: () => {
    const now = Date.now();
    if (projectsCache && now - projectsCache.at < 60_000) return projectsCache.map;
    const map = new Map<string, string>();
    const home = os.homedir();
    for (const f of store.files.values()) {
      if (f.agentId !== null || !f.cwd || f.cwd === home || f.cwd === '/' || now - f.lastTs > 30 * 86_400_000) continue;
      map.set(f.cwd, path.basename(f.cwd));
    }
    projectsCache = { at: now, map };
    return map;
  },
  log: (m) => console.log(m),
});
live.procsCount = () => procs.counts();
const systemNotifier = new SystemNotifier();
const textSearch = new TextSearch(store);
const storage = new Storage({ db, store, hookLog, settings, search: textSearch, dir: DATA_DIR });
live.storageState = () => storage.current();
new ServerNotifications(() => settings.get(), systemNotifier).attach(live);

function about(): AboutInfo {
  const st = db ? (hookLog.flush(), db.stats()) : null;
  const lim = readLimits();
  const lastHook = hooks.recent.length ? hooks.recent[hooks.recent.length - 1].ts : null;
  return {
    version: VERSION,
    dataDir: DATA_DIR,
    hooks: { pluginEnabled: hookPluginEnabled(), eventsReceived: hooks.installed || (st?.rows.hookEvents ?? 0) > 0, lastEventAt: lastHook },
    limits: { capture: lim.capture, updatedAt: lim.limits?.updatedAt ?? null },
    store: { enabled: !!st, fileSummaries: st?.rows.fileSummaries ?? 0, archived: st?.rows.archived ?? 0, hookEvents: st?.rows.hookEvents ?? 0, limits: st?.rows.limits ?? 0 },
    system: { available: systemNotifier.available, tool: systemNotifier.tool, platform: process.platform },
    plan: readPlan(),
    editors: detectEditors(),
  };
}

function dbHealth() {
  if (!db) return { enabled: false };
  hookLog.flush();
  return {
    enabled: true, ...db.stats(),
    archivedInMemory: store.missing.size, warmLoadMs: store.stats.loadMs, pendingWrites: store.isDirty,
    lastFlush: { at: store.persist.lastFlushAt, ms: store.persist.lastFlushMs, rows: store.persist.lastFlushRows, count: store.persist.flushes },
  };
}

// SSE clients with their language; status reasons are rendered per language.
const clients = new Map<http.ServerResponse, Lang>();
const recent = new RecentEvents();
const broadcast = (e: ServerEvent) => {
  // Names are resolved once, now: the console keeps meaningful lines after agents are gone.
  const ctx = e.kind === 'text' ? {} : live.context(e);
  recent.push(e, ctx);
  const byLang = new Map<Lang, string>();
  for (const [c, lang] of clients) {
    let data = byLang.get(lang);
    if (!data) byLang.set(lang, (data = `data: ${JSON.stringify({ ...localizeEvent(e, lang), ...ctx })}\n\n`));
    c.write(data);
  }
};
live.on('event', broadcast);

const server = http.createServer(createHandler({
  store, live, hooks, hookLog, limitsLog, forecaster, settings, terminals, termKey, procs, systemNotifier, textSearch, storage, recent, clients, about, dbHealth, startedAt: t0,
}));

// The CLI (plugin/app/cli.mjs) passes CLORBIT_PID_FILE: the file is written only once the port is ours,
// so two sessions racing to autostart never leave a stale pid behind.
const PID_FILE = env('PID_FILE');
const ownsPidFile = () => { try { return PID_FILE && JSON.parse(fs.readFileSync(PID_FILE, 'utf8')).pid === process.pid; } catch { return false; } };

server.on('error', (e: NodeJS.ErrnoException) => {
  if (e.code === 'EADDRINUSE') console.error(`[clorbit] port ${PORT} on ${HOST} is already in use. Stop the other process or pick another port with CLORBIT_PORT.`);
  else console.error('[clorbit] server error', e);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  if (PID_FILE) {
    try { fs.writeFileSync(PID_FILE, JSON.stringify({ pid: process.pid, port: PORT, version: VERSION, startedAt: new Date().toISOString() }) + '\n'); } catch (e) {
      console.error(`[clorbit] could not write ${PID_FILE}:`, (e as Error).message);
    }
  }
  const lock = env('START_LOCK');
  if (lock) try { fs.rmSync(lock, { force: true }); } catch { /* the CLI cleans up stale locks */ }
  console.log(`[clorbit] v${VERSION} http://${HOST}:${PORT} ready in ${Date.now() - t0} ms; ${store.files.size} files in the database, ${store.missing.size} archived (loaded in ${store.stats.loadMs} ms)`);
  live.start();
  procs.start();
  storage.start();
  limitsLog.start();
  store.coldScan().then(() => {
    const st = store.stats;
    console.log(`[clorbit] scan: ${st.filesTotal} files, parsed ${st.filesParsed} (${(st.bytesParsed / 1e9).toFixed(2)} GB), from cache ${st.fromCache}, ${st.finishedAt! - st.startedAt} ms`);
  }).catch((e) => console.error('[clorbit] scan failed', e));
});

const shutdown = () => {
  live.stop();
  procs.stop();
  limitsLog.stop();
  storage.stop();
  try { hookLog.stop(); store.saveNow(); db?.close(); } catch { /* ignore on shutdown */ }
  for (const c of clients.keys()) c.end();
  if (ownsPidFile()) try { fs.unlinkSync(PID_FILE!); } catch { /* already gone */ }
  server.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
