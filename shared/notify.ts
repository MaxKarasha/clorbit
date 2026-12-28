// Notification detection: turns live snapshots and live events into "notify the user" events.
// Pure and deterministic (time comes from the inputs), shared by the web app (sound, browser
// notifications, toasts) and the server (system notifications).
import type { AgentNode, ClorbitEvent, Limits, LimitsForecast, NotifyEventType, SessionCache, SessionLimitHit, SessionStatus, SkillDuplicate } from './api';
import { forecastWarns } from './forecast';

/** The part of a LiveSession the detector needs. */
export interface DetectSession {
  sessionId: string;
  alive: boolean;
  status: SessionStatus;
  project: string;
  contextTokens: number | null;
  contextLimit: number | null;
  statusCode?: string | null;
  statusArg?: string | null;
  root?: AgentNode;
  /** Automated runs (claude -p, SDK, CI) notify only when `includeAutomated` says so. */
  kind?: 'interactive' | 'automated';
  /** Drives `cache_expiring` and `limit_hit` (LiveSession.cache / limitHit). */
  cache?: SessionCache | null;
  limitHit?: SessionLimitHit | null;
}

export interface DetectSnapshot {
  now: number;
  sessions: DetectSession[];
  limits: Limits | null;
  /** The limits forecast (LiveSnapshot.limitsForecast); drives `limit_forecast`. */
  limitsForecast?: LimitsForecast | null;
  /** Skill names listed more than once (LiveSnapshot.skillDuplicates); drives `skill_duplicate`. */
  skillDuplicates?: SkillDuplicate[];
  /** The size of Clorbit's own data (LiveSnapshot.storage); drives `storage_large`. */
  storage?: { bytes: number; warn: boolean } | null;
  /** While the history scan runs, duplicates found in older sessions are not news. */
  scan?: { done: boolean };
}

export type WaitKind = 'permission' | 'input' | 'you';

export interface NotifyEvent {
  type: NotifyEventType;
  ts: number;
  sessionId: string | null;
  project: string | null;
  /** session_waiting: what the session waits for, and the tool for a permission prompt. */
  wait?: WaitKind;
  tool?: string | null;
  /** subagent_*: the agent type ('Explore', ...), when known. */
  agentType?: string | null;
  /** context_high / limit_high: the fill in percent; limit_high: which window. */
  pct?: number;
  window?: '5h' | '7d';
  /** limit_forecast: the projected time of reaching 100% and the window's reset time;
   *  cache_expiring: when the cache expires (at); limit_hit: the window's reset time, when known. */
  at?: number;
  /** cache_expiring: the context the next turn would write again. */
  tokens?: number | null;
  /** limit_hit: Claude Code's own message. */
  text?: string;
  resetsAt?: number;
  /** How many events were merged into this one (bursts of finished subagents). */
  count?: number;
  /** skill_duplicate: the skill name and its listed keys ('name' = your own, 'plugin:name'). */
  skill?: string;
  copies?: string[];
  /** storage_large: the size on disk. */
  bytes?: number;
}

export interface DetectResult {
  events: NotifyEvent[];
  /** Sessions that stopped waiting (their "waiting" notifications can go away). */
  resolved: string[];
}

export const CONTEXT_HIGH = 0.85;
export const CONTEXT_REARM = 0.75;
export const LIMIT_HIGH = 80;
/** cache_expiring: warn this long before the cache expires, only for the 1 h cache and a context worth keeping. */
export const CACHE_WARN_MS = 5 * 60_000;
export const CACHE_WARN_MIN_TTL = 30 * 60_000;
export const CACHE_WARN_MIN_TOKENS = 50_000;
export const LIMIT_REARM = 75;

/** Identifies a window by its reset time. Reset times jitter by a few seconds between captures: round to the minute. */
function resetKey(at: number | null | undefined): string {
  return at ? String(Math.round(at / 60_000)) : 'unknown';
}

/** Two reset times of the same 5 h window (they jitter between captures). */
const sameWindow = (a: number | null, b: number) => a != null && Math.abs(a - b) <= 10 * 60_000;

/** An idle or waiting session whose 1 h cache, holding a context worth keeping, expires within CACHE_WARN_MS. */
export function cacheWarns(s: DetectSession, now: number): boolean {
  const c = s.cache;
  if (!c || !s.alive || (s.status !== 'idle' && s.status !== 'waiting') || s.limitHit) return false;
  if (c.ttlMs < CACHE_WARN_MIN_TTL || (s.contextTokens ?? 0) < CACHE_WARN_MIN_TOKENS) return false;
  const left = c.expiresAt - now;
  return left > 0 && left <= CACHE_WARN_MS;
}

/** Status reason code → what the session waits for. */
export function waitKind(code: string | null | undefined): WaitKind {
  if (code === 'waitingInput') return 'input';
  if (code === 'waitingPermission' || code === 'probablyPermission' || code === 'waitingPermissionAny') return 'permission';
  return 'you';
}

interface SessState {
  status: SessionStatus;
  statusTs: number;
  alive: boolean;
  project: string;
  code: string | null;
  arg: string | null;
  waitNotified: boolean;
  ctxNotified: boolean;
  automated: boolean;
  /** `cache.at` of the cache already warned about; `limitHit.at` of the limit hit already notified. */
  cacheNotified: number | null;
  limitNotified: number | null;
}

type StatusEvent = Extract<ClorbitEvent, { kind: 'status' }>;

/**
 * Rules:
 * - the first snapshot is a baseline: nothing fires for what is already going on (events before it are ignored);
 * - only sessions with a live process notify, and automated runs only when `includeAutomated()` is true
 *   (a busy pipeline would otherwise ring for every one of its hundreds of runs);
 * - → waiting: once per wait (re-armed when the session leaves `waiting`);
 * - working → idle: the answer is ready;
 * - spawn / finish / compact events (each deduplicated: hooks and transcripts may report the same thing);
 * - context fill crossing 85% (once until it drops below 75%);
 * - a subscription window crossing 80% (once per window, identified by its reset time);
 * - the forecast saying the 5 h window runs out more than 20 min before its reset with at least medium
 *   confidence (once per window; no re-arm, so a forecast that wobbles around the threshold rings once).
 * - a session's request refused by a subscription limit (once per hit; the turn's end is then not "answer ready");
 * - an idle or waiting session's 1 h prompt cache expiring within 5 min while it holds ≥ 50K tokens of context
 *   (once per cache: the next API call refreshes it and re-arms);
 * - a skill name that a session's skill listing has more than once and that no earlier snapshot had (once per name;
 *   names already listed twice at the baseline or while the history scan runs are known, not news).
 * - Clorbit's own data passing its warning size (once, until it is freed or put off).
 * A snapshot older than the latest status event of a session does not override that status.
 */
export class NotifyDetector {
  private sessions = new Map<string, SessState>();
  private baseline = false;
  private limitNotified: { '5h': string | null; '7d': string | null } = { '5h': null, '7d': null };
  /** Reset time of the 5 h window whose early warning was already given. */
  private forecastNotified: number | null = null;
  private agentTypes = new Map<string, string>();
  private seen = new Map<string, number>(); // dedupe keys → ts
  /** Skill names already known to be listed more than once. */
  private dupKnown = new Set<string>();
  private storageWarned = false;

  /** @param includeAutomated read on every decision, so a settings change applies at once. */
  constructor(private includeAutomated: () => boolean = () => false) {}

  get ready(): boolean { return this.baseline; }

  /** Sessions that wait for you or work right now, counted like notifications (live process; automated
   *  runs only when included). Drives the tab badge; follows status events between snapshots. */
  counts(): { waiting: number; working: number } {
    let waiting = 0;
    let working = 0;
    for (const st of this.sessions.values()) {
      if (!this.notifies(st)) continue;
      if (st.status === 'waiting') waiting++;
      else if (st.status === 'working') working++;
    }
    return { waiting, working };
  }

  /** A session that may notify right now. */
  private notifies(st: SessState): boolean {
    return st.alive && (!st.automated || this.includeAutomated());
  }

  onSnapshot(snap: DetectSnapshot): DetectResult {
    const res: DetectResult = { events: [], resolved: [] };
    const now = snap.now;
    for (const s of snap.sessions) if (s.root) this.learnAgents(s.sessionId, s.root);
    if (!this.baseline) {
      for (const s of snap.sessions) {
        const fill = s.contextTokens && s.contextLimit ? s.contextTokens / s.contextLimit : 0;
        this.sessions.set(s.sessionId, {
          status: s.status, statusTs: now, alive: s.alive, project: s.project, code: s.statusCode ?? null, arg: s.statusArg ?? null,
          waitNotified: s.status === 'waiting', ctxNotified: fill > CONTEXT_HIGH, automated: s.kind === 'automated',
          cacheNotified: cacheWarns(s, now) ? s.cache!.at : null, limitNotified: s.limitHit?.at ?? null,
        });
      }
      for (const w of ['5h', '7d'] as const) {
        const { pct, key } = this.limitOf(snap.limits, w);
        if (pct != null && pct > LIMIT_HIGH) this.limitNotified[w] = key;
      }
      const f = snap.limitsForecast?.fiveHour;
      if (f && forecastWarns(f)) this.forecastNotified = f.resetsAt;
      for (const d of snap.skillDuplicates ?? []) this.dupKnown.add(d.name);
      this.storageWarned = !!snap.storage?.warn;
      this.baseline = true;
      return res;
    }
    const present = new Set<string>();
    for (const s of snap.sessions) {
      present.add(s.sessionId);
      let st = this.sessions.get(s.sessionId);
      if (!st) {
        // A session that appeared after the baseline starts from "idle" so a first "waiting" still notifies.
        st = { status: 'idle', statusTs: 0, alive: s.alive, project: s.project, code: null, arg: null, waitNotified: false, ctxNotified: false, automated: s.kind === 'automated', cacheNotified: null, limitNotified: null };
        this.sessions.set(s.sessionId, st);
      }
      st.alive = s.alive;
      st.project = s.project;
      st.automated = s.kind === 'automated';
      if (now >= st.statusTs) this.applyStatus(s.sessionId, st, s.status, now, s.statusCode ?? null, s.statusArg ?? null, res);
      const fill = s.contextTokens && s.contextLimit ? s.contextTokens / s.contextLimit : 0;
      if (fill > CONTEXT_HIGH && !st.ctxNotified && this.notifies(st)) {
        st.ctxNotified = true;
        res.events.push({ type: 'context_high', ts: now, sessionId: s.sessionId, project: st.project, pct: Math.round(fill * 100) });
      } else if (fill < CONTEXT_REARM) st.ctxNotified = false;
      if (cacheWarns(s, now) && st.cacheNotified !== s.cache!.at && this.notifies(st)) {
        st.cacheNotified = s.cache!.at;
        res.events.push({ type: 'cache_expiring', ts: now, sessionId: s.sessionId, project: st.project, at: s.cache!.expiresAt, tokens: s.contextTokens });
      }
      const hit = s.limitHit;
      if (hit && st.limitNotified !== hit.at && this.notifies(st)) {
        st.limitNotified = hit.at;
        res.events.push({
          type: 'limit_hit', ts: now, sessionId: s.sessionId, project: st.project, text: hit.text,
          ...(hit.window ? { window: hit.window } : {}), ...(hit.resetsAt ? { at: hit.resetsAt } : {}),
        });
      }
    }
    for (const [sid, st] of this.sessions) {
      if (present.has(sid)) continue;
      if (st.status === 'waiting') res.resolved.push(sid);
      this.sessions.delete(sid);
    }
    for (const w of ['5h', '7d'] as const) {
      const { pct, key } = this.limitOf(snap.limits, w);
      if (pct == null) continue;
      if (pct > LIMIT_HIGH && this.limitNotified[w] !== key) {
        this.limitNotified[w] = key;
        res.events.push({ type: 'limit_high', ts: now, sessionId: null, project: null, pct: Math.round(pct), window: w });
      } else if (pct < LIMIT_REARM) this.limitNotified[w] = null;
    }
    const f = snap.limitsForecast?.fiveHour;
    if (f && forecastWarns(f)) {
      if (!sameWindow(this.forecastNotified, f.resetsAt!)) {
        this.forecastNotified = f.resetsAt;
        res.events.push({ type: 'limit_forecast', ts: now, sessionId: null, project: null, pct: Math.round(f.pct ?? 0), window: '5h', at: f.hitsAt!, resetsAt: f.resetsAt! });
      }
    }
    const scanning = snap.scan ? !snap.scan.done : false;
    for (const d of snap.skillDuplicates ?? []) {
      if (this.dupKnown.has(d.name)) continue;
      this.dupKnown.add(d.name);
      if (!scanning) res.events.push({ type: 'skill_duplicate', ts: now, sessionId: null, project: d.project, skill: d.name, copies: d.copies });
    }
    if (snap.storage) {
      if (snap.storage.warn && !this.storageWarned) res.events.push({ type: 'storage_large', ts: now, sessionId: null, project: null, bytes: snap.storage.bytes });
      this.storageWarned = snap.storage.warn;
    }
    this.gc(now);
    return res;
  }

  onEvent(e: ClorbitEvent): DetectResult {
    const res: DetectResult = { events: [], resolved: [] };
    if (!this.baseline) return res;
    const st = this.sessions.get(e.sessionId);
    if (e.kind === 'spawn') this.agentTypes.set(`${e.sessionId}:${e.agentId}`, e.agentType);
    if (!st || !this.notifies(st)) {
      // Still track statuses of known sessions so a later snapshot does not replay them.
      if (st && e.kind === 'status') this.applyStatus(e.sessionId, st, e.status, e.ts, (e as StatusEvent).code ?? null, (e as StatusEvent).arg ?? null, res);
      return res;
    }
    const base = { ts: e.ts, sessionId: e.sessionId, project: st.project };
    switch (e.kind) {
      case 'status':
        this.applyStatus(e.sessionId, st, e.status, e.ts, e.code ?? null, e.arg ?? null, res);
        break;
      case 'spawn':
        if (this.once(`spawn:${e.sessionId}:${e.agentId}`, e.ts)) res.events.push({ type: 'subagent_spawned', ...base, agentType: e.agentType });
        break;
      case 'finish':
        if (this.once(`finish:${e.sessionId}:${e.agentId}`, e.ts)) {
          res.events.push({ type: 'subagent_finished', ...base, agentType: this.agentTypes.get(`${e.sessionId}:${e.agentId}`) ?? null });
        }
        break;
      case 'compact': {
        // PreCompact (hook) and the transcript's compaction boundary describe the same compaction.
        const last = this.seen.get(`compact:${e.sessionId}`);
        this.seen.set(`compact:${e.sessionId}`, e.ts);
        if (last == null || Math.abs(e.ts - last) > 120_000) res.events.push({ type: 'compaction', ...base });
        break;
      }
    }
    return res;
  }

  private applyStatus(sid: string, st: SessState, status: SessionStatus, ts: number, code: string | null, arg: string | null, res: DetectResult) {
    if (ts < st.statusTs) return;
    const prev = st.status;
    st.statusTs = ts;
    if (status === prev) {
      // Same status, maybe a more precise reason (e.g. the tool of a permission prompt).
      if (code) { st.code = code; st.arg = arg; }
      return;
    }
    st.status = status;
    st.code = code;
    st.arg = arg;
    if (prev === 'waiting') {
      st.waitNotified = false;
      res.resolved.push(sid);
    }
    if (!this.notifies(st)) return;
    if (status === 'waiting' && !st.waitNotified) {
      st.waitNotified = true;
      res.events.push({ type: 'session_waiting', ts, sessionId: sid, project: st.project, wait: waitKind(code), tool: arg });
    } else if (prev === 'working' && status === 'idle' && code !== 'limitHit') {
      // A turn cut short by a limit is not an answer: limit_hit tells about it.
      res.events.push({ type: 'session_done', ts, sessionId: sid, project: st.project });
    }
  }

  private limitOf(l: Limits | null, w: '5h' | '7d'): { pct: number | null; key: string } {
    if (!l || (w === '5h' && l.fiveHourWindow === 'none')) return { pct: null, key: '' };
    const pct = w === '5h' ? l.fiveHourPct : l.sevenDayPct;
    const at = w === '5h' ? l.fiveHourResetsAt : l.sevenDayResetsAt;
    return { pct, key: resetKey(at) };
  }

  private learnAgents(sid: string, n: AgentNode) {
    if (n.depth > 0) this.agentTypes.set(`${sid}:${n.id}`, n.type);
    for (const c of n.children) this.learnAgents(sid, c);
  }

  private once(key: string, ts: number): boolean {
    if (this.seen.has(key)) return false;
    this.seen.set(key, ts);
    return true;
  }

  private gc(now: number) {
    if (this.seen.size > 4000) for (const [k, ts] of this.seen) if (now - ts > 3_600_000) this.seen.delete(k);
    if (this.agentTypes.size > 4000) this.agentTypes.clear();
  }
}
