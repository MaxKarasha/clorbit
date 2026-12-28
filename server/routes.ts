// Every HTTP route in two tables: `writes` (POST / PUT, each with its guard) and `reads` (GET / HEAD).
// index.ts wires the services and passes them in; nothing here keeps state.
import type http from 'node:http';
import { INSIGHT_PAGES, type AboutInfo, type InsightPage, type StorageAction } from '../shared/api';
import { HISTORY_MONTHS, monthsAgo, RECOMMEND_DAYS } from '../shared/settings';
import { appliedResults } from './applied';
import { attribution, overview, parseRange, sessions } from './analytics';
import { sessionAgentChanges } from './changes';
import { DATA_DIR, DIST_DIR, PORT, SERVE_WEB, VERSION } from './config';
import { openSkillFile } from './editor';
import type { HookLog } from './hook-log';
import type { Hooks } from './hooks';
import { decode, isJson, json, localHost, localOrigin, readBody, serveStatic } from './http';
import { errorText, parseLang, type Lang } from './i18n';
import { insights } from './insights';
import type { LimitsForecaster } from './limits-forecast';
import { parseTsRange, type LimitsLog } from './limits-log';
import { readLimits, type Live } from './live';
import { notifyTestBody, type SystemNotifier } from './notifier';
import type { ProcsScanner } from './procs';
import type { RecentEvents } from './recent-events';
import { sessionReplay } from './replay';
import { searchMeta, type TextSearch } from './search';
import { sessionDetail } from './session-detail';
import type { SettingsStore } from './settings';
import { sinceReport } from './since';
import { skillInventory } from './skills';
import { skillDetail, skillFile, skillsReport } from './skills-api';
import type { Storage } from './storage';
import type { Store } from './store';
import type { TerminalLocator } from './terminal';

export interface RouteDeps {
  store: Store;
  live: Live;
  hooks: Hooks;
  hookLog: HookLog;
  limitsLog: LimitsLog;
  forecaster: LimitsForecaster;
  settings: SettingsStore;
  terminals: TerminalLocator;
  /** Cache key of a process (a pid can be reused by a later session). */
  termKey: (pid: { pid: number; startedAt: number | null }) => string;
  procs: ProcsScanner;
  systemNotifier: SystemNotifier;
  textSearch: TextSearch;
  storage: Storage;
  recent: RecentEvents;
  /** SSE clients with their language. */
  clients: Map<http.ServerResponse, Lang>;
  about: () => AboutInfo;
  dbHealth: () => object;
  startedAt: number;
}

interface Ctx {
  req: http.IncomingMessage;
  res: http.ServerResponse;
  q: URLSearchParams;
  lang: Lang;
  err: ReturnType<typeof errorText>;
  /** Capture groups of the route's pattern, still URI-encoded. */
  m: string[];
}

interface Route { method?: 'POST' | 'PUT'; path: string | RegExp; run: (c: Ctx) => unknown }

/**
 * Who may call a writing route. `local-json`: a local page only, JSON only (a cross-site form cannot send it);
 * `local`: a local page, any body; `any`: the hooks' curl.
 */
type Guard = 'local-json' | 'local' | 'any';

function guarded(guard: Guard, { req, res, err }: Ctx): boolean {
  if (guard !== 'any' && !localOrigin(req)) { json(res, 403, { error: err.forbidden }); return false; }
  if (guard === 'local-json' && !isJson(req)) { json(res, 415, { error: err.jsonOnly }); return false; }
  return true;
}

const SESSION_ID = /^[\w-]{8,64}$/;
const AGENT_ID = /^[\w-]{1,80}$/;

const searchQuery = (q: URLSearchParams) => (q.get('q') ?? '').trim().slice(0, 200);

/** A URI-encoded id from the path when it looks like one, otherwise null. */
function idOf(raw: string, re: RegExp): string | null {
  const id = decode(raw);
  return id !== null && re.test(id) ? id : null;
}

export function createHandler(d: RouteDeps): http.RequestListener {
  const { store, live, settings } = d;
  const ok = (c: Ctx, body: unknown) => json(c.res, 200, body);
  const orNotFound = (c: Ctx, body: unknown, error: string) => (body ? ok(c, body) : json(c.res, 404, { error }));

  const writes: (Route & { method: 'POST' | 'PUT'; guard: Guard })[] = [
    {
      method: 'POST', path: '/api/hook', guard: 'any',
      run: async (c) => {
        const body = await readBody(c.req);
        let j: any = null;
        try { j = JSON.parse(body); } catch { /* not JSON */ }
        for (const e of d.hooks.ingest(j)) live.emitEvent(e);
        d.hookLog.record(j);
        ok(c, { ok: true });
      },
    },
    {
      method: 'PUT', path: '/api/settings', guard: 'local-json',
      run: async (c) => {
        let j: unknown;
        try { j = JSON.parse(await readBody(c.req, 64_000)); } catch { return json(c.res, 400, { error: c.err.badJson }); }
        ok(c, settings.update(j));
      },
    },
    {
      method: 'POST', path: '/api/notify/test', guard: 'local',
      run: (c) => {
        if (!d.systemNotifier.available) return ok(c, { ok: false, error: 'unavailable' });
        const sent = d.systemNotifier.send('Clorbit', notifyTestBody(c.lang));
        ok(c, sent ? { ok: sent } : { ok: sent, error: 'rate-limited' });
      },
    },
    {
      // Brings the session's terminal to the front.
      method: 'POST', path: /^\/api\/session\/([^/]+)\/terminal$/, guard: 'local-json',
      run: async (c) => {
        const id = idOf(c.m[0], SESSION_ID);
        if (!id) return json(c.res, 400, { error: c.err.badSession });
        const pid = live.pids.get(id);
        if (!pid?.alive) return ok(c, { ok: false, name: null, precision: 'none', error: 'not-live' });
        ok(c, await d.terminals.focus(pid.pid, settings.get().terminal.app, d.termKey(pid)));
      },
    },
    {
      // Opens a skill's file in the editor or reveals it. The path comes from the inventory, never from the request.
      method: 'POST', path: /^\/api\/skills\/([^/]{1,600})\/open$/, guard: 'local-json',
      run: async (c) => {
        const id = decode(c.m[0]);
        let body: any;
        try { body = JSON.parse(await readBody(c.req, 8_000)); } catch { return json(c.res, 400, { error: c.err.badJson }); }
        if (id === null) return json(c.res, 400, { error: c.err.badJson });
        const def = skillInventory(store).find((s) => s.id === id);
        if (!def) return json(c.res, 404, { error: c.err.skillNotFound });
        const action = body?.action === 'reveal' ? 'reveal' : 'editor';
        const rel = typeof body?.rel === 'string' ? body.rel : undefined;
        ok(c, await openSkillFile(def, { action, rel }, settings.get().editor.app));
      },
    },
    {
      // Stops a process group the user confirmed in the UI. The server checks that the pid is on its own list and
      // still has the same start time (a reused pid is refused).
      method: 'POST', path: '/api/procs/stop', guard: 'local-json',
      run: async (c) => {
        let body: any;
        try { body = JSON.parse(await readBody(c.req, 4_000)); } catch { return json(c.res, 400, { error: c.err.badJson }); }
        const pid = Number(body?.pid), start = Number(body?.start);
        const pids = Array.isArray(body?.pids) ? body.pids.map(Number).filter((n: number) => Number.isInteger(n) && n > 1).slice(0, 500) : [];
        if (!Number.isInteger(pid) || pid <= 1 || !Number.isFinite(start) || start <= 0 || !pids.length) return json(c.res, 400, { error: c.err.badProc });
        ok(c, await d.procs.stopGroup(pid, start, pids));
      },
    },
    {
      // Deletes Clorbit's own data the user confirmed in the UI (never anything of Claude Code's).
      method: 'POST', path: '/api/storage/clean', guard: 'local-json',
      run: async (c) => {
        let body: unknown;
        try { body = JSON.parse(await readBody(c.req, 4_000)); } catch { return json(c.res, 400, { error: c.err.badJson }); }
        const a = storageAction(body);
        if (!a) return json(c.res, 400, { error: c.err.badJson });
        ok(c, await d.storage.clean(a));
      },
    },
  ];

  /** A cleanup request in a known shape; history only for the periods the page offers. */
  const storageAction = (b: any): StorageAction | null => {
    if (b?.action === 'events' || b?.action === 'search') return { action: b.action };
    if (b?.action !== 'history' || !Number.isInteger(b.sessions) || b.sessions < 1) return null;
    return HISTORY_MONTHS.some((m) => monthsAgo(m, Date.now()) === b.before) ? { action: 'history', before: b.before, sessions: b.sessions } : null;
  };

  // The first match wins, so the catch-all session route comes after the longer ones.
  const reads: Route[] = [
    { path: '/api/health', run: (c) => ok(c, { app: 'clorbit', version: VERSION, pid: process.pid, port: PORT, dataDir: DATA_DIR, uptimeMs: Date.now() - d.startedAt }) },
    { path: '/api/live', run: (c) => ok(c, live.snapshot(c.lang)) },
    { path: '/api/settings', run: (c) => ok(c, settings.get()) },
    { path: '/api/about', run: (c) => ok(c, d.about()) },
    { path: '/api/events/recent', run: (c) => ok(c, d.recent.list(c.lang, Number(c.q.get('limit') ?? 500))) },
    {
      path: '/api/events',
      run: ({ req, res, lang }) => {
        res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' });
        res.write(': clorbit\n\n');
        d.clients.set(res, lang);
        const hb = setInterval(() => res.write(': heartbeat\n\n'), 15_000);
        req.on('close', () => { clearInterval(hb); d.clients.delete(res); });
      },
    },
    { path: '/api/analytics/overview', run: (c) => ok(c, overview(store, parseRange(c.q))) },
    { path: '/api/analytics/attribution', run: (c) => ok(c, attribution(store, parseRange(c.q), c.lang)) },
    { path: '/api/analytics/sessions', run: (c) => ok(c, sessions(store, parseRange(c.q), c.q.get('project'))) },
    { path: '/api/skills', run: (c) => ok(c, skillsReport(store, parseRange(c.q))) },
    {
      // Ids hold ':' and '/' (project:github.com/me/repo:name), so the client sends them URI-encoded.
      path: /^\/api\/skills\/([^/]{1,600})(\/file)?$/,
      run: (c) => {
        const id = decode(c.m[0]);
        if (id === null) return json(c.res, 400, { error: c.err.skillNotFound });
        orNotFound(c, c.m[1] ? skillFile(store, id, c.q.get('rel') ?? '') : skillDetail(store, id, parseRange(c.q)), c.err.skillNotFound);
      },
    },
    {
      path: /^\/api\/session\/([^/]+)\/replay$/,
      run: async (c) => {
        const id = idOf(c.m[0], SESSION_ID);
        if (!id) return json(c.res, 400, { error: c.err.badSession });
        orNotFound(c, await sessionReplay(store, id, !!live.pids.get(id)?.alive, c.lang), c.err.notFound);
      },
    },
    {
      path: /^\/api\/session\/([^/]+)\/agent\/([^/]+)\/changes$/,
      run: async (c) => {
        const id = idOf(c.m[0], SESSION_ID);
        const agent = idOf(c.m[1], AGENT_ID);
        if (!id || !agent) return json(c.res, 400, { error: c.err.badSession });
        orNotFound(c, await sessionAgentChanges(store, id, agent), c.err.notFound);
      },
    },
    {
      path: /^\/api\/session\/(.*)$/,
      run: async (c) => {
        const id = idOf(c.m[0], SESSION_ID);
        if (!id) return json(c.res, 400, { error: c.err.badSession });
        const pid = live.pids.get(id);
        const alive = !!pid?.alive;
        orNotFound(c, await sessionDetail(store, id, alive, c.lang, alive ? pid?.status ?? null : null), c.err.notFound);
      },
    },
    { path: '/api/insights/applied', run: (c) => ok(c, appliedResults(store, settings.get().recommendations.applied)) },
    {
      path: '/api/insights',
      run: (c) => {
        const page = c.q.get('page');
        if (page !== null && !INSIGHT_PAGES.includes(page as InsightPage)) return ok(c, []);
        const nd = Number(c.q.get('unusedDays'));
        const unusedDays = Number.isFinite(nd) && nd > 0
          ? Math.round(Math.min(RECOMMEND_DAYS.max, Math.max(RECOMMEND_DAYS.min, nd)))
          : settings.get().recommendations.unusedDays;
        const session = c.q.get('session');
        if (session !== null && !SESSION_ID.test(session)) return json(c.res, 400, { error: c.err.badSession });
        ok(c, insights(store, parseRange(c.q), d.hookLog, c.lang, {
          page: (page as InsightPage | null) ?? undefined,
          unusedDays,
          session: session ?? undefined,
          limits: () => d.forecaster.get(readLimits().limits),
        }));
      },
    },
    { path: '/api/search', run: (c) => ok(c, searchMeta(store, searchQuery(c.q))) },
    { path: '/api/search/text', run: async (c) => ok(c, await d.textSearch.query(searchQuery(c.q))) },
    { path: '/api/since', run: (c) => ok(c, sinceReport(store, live.snapshot(c.lang), Number(c.q.get('ts')) || Date.now(), (id, main) => live.kindOf(id, main).kind)) },
    { path: '/api/storage', run: (c) => ok(c, d.storage.report()) },
    { path: '/api/procs', run: async (c) => ok(c, await d.procs.report(c.lang)) },
    { path: '/api/limits/history', run: (c) => { const r = parseTsRange(c.q); ok(c, d.limitsLog.history(r.from, r.to)); } },
    { path: '/api/limits/forecast', run: (c) => ok(c, d.forecaster.get(readLimits().limits)) },
    { path: '/api/debug/scan', run: (c) => ok(c, { ...store.stats, files: store.files.size, archived: store.missing.size, hooksRecent: d.hooks.recent.slice(-20), uptimeMs: Date.now() - d.startedAt, db: d.dbHealth() }) },
    { path: '/api/debug/db', run: (c) => ok(c, d.dbHealth()) },
  ];

  /** The first route for the path, with its capture groups. */
  function match<R extends Route>(routes: R[], p: string): { route: R; m: string[] } | null {
    for (const route of routes) {
      if (typeof route.path === 'string') { if (route.path === p) return { route, m: [] }; continue; }
      const m = route.path.exec(p);
      if (m) return { route, m: m.slice(1) };
    }
    return null;
  }

  return async (req, res) => {
    if (!localHost(req)) return json(res, 403, { error: errorText('en').forbidden });
    // A target like '//' is not a URL: thrown here, outside the try, it would take the whole process down.
    if (!URL.canParse(req.url ?? '/', 'http://localhost')) return json(res, 400, { error: errorText('en').unknownRoute });
    const url = new URL(req.url ?? '/', 'http://localhost');
    const p = url.pathname;
    const lang = parseLang(url.searchParams);
    const c: Ctx = { req, res, q: url.searchParams, lang, err: errorText(lang), m: [] };
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        const hit = match(writes.filter((r) => r.method === req.method), p);
        if (!hit) return json(res, 405, { error: c.err.getOnly });
        if (guarded(hit.route.guard, c)) await hit.route.run({ ...c, m: hit.m });
        return;
      }
      const hit = match(reads, p);
      if (hit) { await hit.route.run({ ...c, m: hit.m }); return; }
      if (p.startsWith('/api/')) return json(res, 404, { error: c.err.unknownRoute });
      if (SERVE_WEB) return serveStatic(res, DIST_DIR, p);
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Clorbit API. To serve the web app from here: pnpm start (or CLORBIT_SERVE_WEB=1 after pnpm build).');
    } catch (e) {
      console.error('[clorbit] request failed', p, e);
      if (!res.headersSent) json(res, 500, { error: String((e as Error)?.message ?? e) });
      else res.end();
    }
  };
}
