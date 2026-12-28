// Shared contract between the server (server/) and the web app (web/).
// All timestamps are epoch milliseconds. All dates are local 'YYYY-MM-DD'.
// Tokens are taken from message.usage in Claude Code transcripts, deduplicated by requestId.
// Human-readable strings produced by the server follow the `lang` query parameter ('en' | 'uk', default 'en').

export interface Tokens {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export type AgentStatus = 'working' | 'waiting' | 'idle' | 'done';
export type SessionStatus = 'working' | 'waiting' | 'idle' | 'stopped';

/** Agent tree node. The root is the session's main agent (id 'main', depth 0). */
export interface AgentNode {
  id: string;                 // 'main' or the subagent's agentId (from the agent-<id>.jsonl file name)
  type: string;               // 'main' or agentType from meta ('Explore', 'Plan', 'general-purpose', ...)
  description: string | null; // task given by the parent (meta.description)
  depth: number;              // 0 = main, 1..3 = subagents
  status: AgentStatus;
  model: string | null;       // e.g. 'claude-opus-5-5'
  effort: string | null;      // 'low' | 'medium' | 'high' | 'xhigh' | 'max' | null
  currentTool: string | null; // short label of the latest call, e.g. 'Grep "useAuth"', 'Bash: pnpm test'
  lastText: string | null;    // latest assistant text (not thinking), up to 240 chars
  startedAt: number;
  lastActivity: number;
  tokens: Tokens;
  toolCalls: number;
  finishedChildren: number;   // how many direct subagents have finished
  children: AgentNode[];      // active (unfinished) direct subagents only
}

export interface LiveSession {
  sessionId: string;
  pid: number | null;
  alive: boolean;               // the process is alive (sessions/<pid>.json + pid check)
  title: string | null;         // the name you gave it in Clorbit, else Claude Code's /rename title, the Cowork title, the latest ai-title
  /** Additive (0.7+): only for a session you renamed in Clorbit — the title it would have otherwise (null if none). */
  autoTitle?: string | null;
  name: string | null;          // name from sessions/<pid>.json
  cwd: string;
  project: string;              // basename(cwd)
  gitBranch: string | null;
  model: string | null;
  effort: string | null;
  permissionMode: string | null;
  status: SessionStatus;
  statusSince: number;
  statusReason: string | null;  // e.g. 'Probably waiting for permission: Bash', 'Answer ready' (localized)
  statusCode?: string | null;   // language-neutral reason code ('waitingPermission', 'answerReady', ...)
  statusArg?: string | null;    // its argument, e.g. the tool name of 'waitingPermission'
  startedAt: number;
  lastActivity: number;
  tokens: Tokens;               // the whole session, subagents included
  tokens24h: number;            // sum of all Tokens fields over the last 24 h
  contextTokens: number | null; // input + cacheRead + cacheWrite of the main agent's latest turn
  contextLimit: number | null;  // 200000 or 1000000 depending on the model / [1m] suffix; null if unknown
  subagentsTotal: number;       // all subagents of the session (finished included)
  subagentsActive: number;
  compactions: number;
  root: AgentNode;
  /** 'automated' for runs nobody types into: `claude -p` from scripts/CI, the Agent SDK, GitHub Actions,
   *  scheduled routines (entrypoint `sdk-*` / `*github-action` / `mcp` / `remote_trigger`, a daemon process, or a
   *  first turn sent by the SDK or a scheduler). Additive: absent from servers older than 0.2.1 (treat as interactive). */
  kind?: SessionKind;
  /** Claude Code's entrypoint of the session ('cli', 'sdk-cli', 'sdk-ts', 'claude-vscode', ...), when known. */
  entrypoint?: string | null;
  /** Additive (0.6+): where the session's terminal is and how precisely "Open in terminal" can reach it;
   *  only for live sessions on a server that can switch terminals (null otherwise, or when the button is off). */
  terminal?: TerminalInfo | null;
  /** Additive (0.7+): 'cowork' for a Cowork session of the Claude desktop app (its title is the desktop's, its
   *  project the folder it was given or 'Cowork'; it has no process, so it is live while recently active).
   *  Absent for Claude Code's own sessions. */
  source?: SessionSource;
  /** Additive (0.10+): the prompt cache of the main agent; only for live Claude Code sessions with a known last call. */
  cache?: SessionCache | null;
  /** Additive (0.10+): the latest request hit a subscription limit and nothing succeeded since. */
  limitHit?: SessionLimitHit | null;
}

export type SessionSource = 'cowork';

/** Additive (0.10+): the prompt cache of a live session's main agent. Every API call refreshes it; after `ttlMs`
 *  without one it expires and the next turn writes the whole context again. */
export interface SessionCache {
  /** The main agent's last API call (epoch ms). */
  at: number;
  /** 3 600 000 (the 1 h cache Claude Code uses on subscriptions) or 300 000 (5 min). */
  ttlMs: number;
  expiresAt: number;
  /** The context the next turn would have to write again if the cache expired (LiveSession.contextTokens). */
  tokens: number | null;
  /** The TTL is a guess from the plan (no cache write seen yet in this transcript). */
  estimated: boolean;
}

/** Additive (0.10+): the session's latest request was refused by a subscription limit (HTTP 429 from Claude Code). */
export interface SessionLimitHit {
  at: number;
  /** Claude Code's own message, e.g. "You've hit your weekly limit · resets 5am (Europe/Kiev)". */
  text: string;
  /** Which window, from the message; null when it does not say. */
  window: '5h' | '7d' | null;
  /** The window's reset time from the status-line capture, when known and later than the hit. */
  resetsAt: number | null;
}

// ---------- Processes started by sessions ----------

/** active: the session is alive and the process is under its `claude`; detached: the session is alive but the
 *  process left its tree; closed: the session that started it has ended; unknown: no session is known. */
export type ProcState = 'active' | 'detached' | 'closed' | 'unknown';

export interface ProcNode { pid: number; name: string; depth: number }

/** One row of the Processes page: a root process started by a session's Bash tool (or an orphan in a project
 *  folder) together with all its descendants. */
export interface ProcGroup {
  pid: number;
  /** Start time of the root process (epoch ms): together with the pid it identifies the process for a stop. */
  start: number;
  /** The command Claude ran (taken out of Claude Code's Bash wrapper), else the root's command. */
  label: string;
  /** Kind and tool: 'Node.js · vite (run dev)', 'Python · http.server', 'shell · waits for out.png'. */
  what: string;
  /** The process that does the work (the one listening on a port, else the deepest non-shell one). */
  mainCommand: string;
  tree: ProcNode[];
  pids: number[];
  cwd: string | null;
  /** 'clorbit', 'clorbit/web', 'clorbit ⑂ agent-abf0' (a worktree), or a ~-relative path. */
  where: string;
  project: string | null;
  state: ProcState;
  session: { id: string; title: string | null; project: string | null } | null;
  ports: number[];
  rssMb: number;
  cpu: number;
}

/** GET /api/procs. `supported` is false on platforms without `ps` (Windows). */
export interface ProcsReport {
  scannedAt: number;
  supported: boolean;
  groups: ProcGroup[];
}

/** POST /api/procs/stop. Only a group from the current list, with the same root pid and start time, is stopped. */
export interface ProcStopRequest {
  pid: number;
  start: number;
  /** The pids shown in the confirmation: only these (still in the group) are signalled. */
  pids: number[];
}
export interface ProcStopResult {
  ok: boolean;
  /** How many processes were signalled. */
  stopped: number;
  /** Pids still alive after SIGKILL (normally empty). */
  survivors: number[];
  error?: 'gone' | 'not-listed' | 'unsupported' | 'failed';
}

/** Counters for the Processes tab (LiveSnapshot.procs). */
export interface ProcsCount { total: number; orphaned: number }

// ---------- Terminals ("Open in terminal") ----------

/** Terminal apps Clorbit knows by name. Any other macOS app is still brought to the front by its bundle id. */
export type TerminalApp = 'warp' | 'iterm' | 'terminal' | 'ghostty' | 'wezterm' | 'kitty' | 'alacritty' | 'vscode' | 'cursor' | 'windsurf';
export const TERMINAL_APPS: TerminalApp[] = ['warp', 'iterm', 'terminal', 'ghostty', 'wezterm', 'kitty', 'alacritty', 'vscode', 'cursor', 'windsurf'];
export const TERMINAL_NAMES: Record<TerminalApp, string> = {
  warp: 'Warp', iterm: 'iTerm2', terminal: 'Terminal', ghostty: 'Ghostty', wezterm: 'WezTerm', kitty: 'kitty',
  alacritty: 'Alacritty', vscode: 'VS Code', cursor: 'Cursor', windsurf: 'Windsurf',
};
/** Settings → Terminal: detect the app per session, always use one app, or hide the button. */
export type TerminalChoice = 'auto' | 'off' | TerminalApp;
/** tab: the session's own tab or pane is selected; app: only the app comes to the front; none: not reachable. */
export type TerminalPrecision = 'tab' | 'app' | 'none';

export interface TerminalInfo {
  /** A known app, 'other' (an unknown app found by its bundle or path), or null when nothing was found. */
  app: TerminalApp | 'other' | null;
  /** Display name: 'Warp', 'iTerm2', 'Hyper', ... (null when unknown). */
  name: string | null;
  precision: TerminalPrecision;
  /** The session runs inside tmux (its pane is selected first). */
  tmux?: boolean;
}

/** POST /api/session/:id/terminal. `warning` explains a fallback: the app came up, but not the exact tab. */
export interface TerminalFocusResult {
  ok: boolean;
  name: string | null;
  precision: TerminalPrecision;
  error?: 'not-live' | 'off' | 'unsupported' | 'failed';
  warning?: 'permission' | 'tab-not-found';
}

// ---------- Editors ("Open in editor" for skill files) ----------

export type EditorApp = 'vscode' | 'cursor' | 'windsurf' | 'zed' | 'sublime' | 'rider' | 'webstorm' | 'idea' | 'xcode';
export const EDITOR_APPS: EditorApp[] = ['vscode', 'cursor', 'windsurf', 'zed', 'sublime', 'rider', 'webstorm', 'idea', 'xcode'];
export const EDITOR_NAMES: Record<EditorApp, string> = {
  vscode: 'VS Code', cursor: 'Cursor', windsurf: 'Windsurf', zed: 'Zed', sublime: 'Sublime Text',
  rider: 'Rider', webstorm: 'WebStorm', idea: 'IntelliJ IDEA', xcode: 'Xcode',
};
/** Settings → Editor: the first installed of a short list, the system's default app for text, or one editor. */
export type EditorChoice = 'auto' | 'system' | EditorApp;

/** POST /api/skills/:id/open. The path is rebuilt from the inventory; `rel` must be one of the skill's files. */
export interface SkillOpenRequest { action: 'editor' | 'reveal'; rel?: string }
export interface SkillOpenResult { ok: boolean; app?: string; error?: 'not-found' | 'unsupported' | 'failed' }

export type SessionKind = 'interactive' | 'automated';

/** Whether a subscription window exists: reported by the status line ('present'), known to be absent
 *  ('none' — e.g. plans with only a weekly limit), or not known. */
export type WindowPresence = 'present' | 'none' | 'unknown';

export interface Limits {
  fiveHourPct: number | null;
  fiveHourResetsAt: number | null;
  sevenDayPct: number | null;
  sevenDayResetsAt: number | null;
  updatedAt: number;
  /** Additive (0.3+): 'none' when the status line reports the 7-day window but no 5-hour one. */
  fiveHourWindow?: WindowPresence;
}

/** One recorded change of subscription limits (from the statusline capture).
 *  The reset times are additive (absent from servers older than 0.3): they tell windows apart. */
export interface LimitsPoint {
  ts: number;
  fiveHourPct: number | null;
  sevenDayPct: number | null;
  fiveHourResetsAt?: number | null;
  sevenDayResetsAt?: number | null;
}

export type LimitWindow = '5h' | '7d';
export type ForecastConfidence = 'low' | 'medium' | 'high';
/** What a forecast is based on: the limits history itself, transcript tokens calibrated against it, or nothing. */
export type ForecastBasis = 'limits' | 'tokens' | 'none';

/** Forecast of one subscription window (see shared/forecast.ts). Percentages are 0..100. */
export interface WindowForecast {
  window: LimitWindow;
  pct: number | null;          // latest used % (0 once the reset time has passed)
  resetsAt: number | null;     // null when unknown or already passed
  ratePerHour: number;         // estimated burn, % per hour (>= 0)
  hitsAt: number | null;       // projected time of reaching 100%; null = lasts until the reset (or no forecast)
  pctAtReset: number | null;   // projected % at the reset (capped at 100); null = no forecast
  confidence: ForecastConfidence;
  basis: ForecastBasis;
  points: number;              // limit points of the current window the forecast used
  exhausted?: boolean;         // already at 100%
  reset?: boolean;             // the last known reset time has passed; waiting for fresh data
  noWindow?: boolean;          // additive (0.3+): the plan has no such window (the status line reports none)
}

/** GET /api/limits/forecast (also LiveSnapshot.limitsForecast). */
export interface LimitsForecast {
  source: 'statusline' | 'none';
  now: number;
  updatedAt: number | null;    // when the status line last wrote the values
  fiveHour: WindowForecast;
  sevenDay: WindowForecast;
}

/** The signed-in Claude subscription, from `oauthAccount` in ~/.claude.json (only the plan fields are read).
 *  Additive (0.3+): absent from older servers; null when Claude Code is not signed in with a subscription. */
export interface Plan {
  name: string | null;   // planDisplayName, e.g. 'Max', 'Pro' (or derived from the organization type)
  tier: string | null;   // rate-limit multiplier from the rate-limit tier, e.g. '20×', '5×'
  type: string | null;   // organizationType, e.g. 'claude_max'
  since: string | null;  // subscriptionCreatedAt (ISO 8601)
}

export interface LiveSnapshot {
  now: number;
  sessions: LiveSession[];      // live ones + those active within the last 24 h
  totals: {
    tokens24h: Tokens;
    tokensToday: Tokens;
    burnPerMin: number;         // tokens/min (all fields) over the last 10 min
    burnSeries: number[];       // 30 one-minute points, oldest first (sparkline)
    activeSessions: number;     // live processes
    workingSessions: number;
    waitingSessions: number;
    workingSubagents: number;
    finishedSubagents24h: number;
    cacheHitRate24h: number;    // cacheRead / (input + cacheRead + cacheWrite), 0..1
    projects24h: number;
  };
  limits: Limits | null;        // null when there is no source (the status line does not save its input)
  /** Additive (0.3+): the forecast of both windows, so the HUD needs no extra request. */
  limitsForecast?: LimitsForecast | null;
  /** Additive (0.3+): the subscription plan; null without a signed-in subscription. */
  plan?: Plan | null;
  hooksInstalled: boolean;
  statuslineCapture: boolean;
  /** Additive (0.7+): the Claude desktop app's Cowork sessions were found (the galaxy then offers its Cowork switch). */
  cowork?: boolean;
  /** Additive (0.10+): processes started by sessions, from the last background scan (null before the first one
   *  or where processes cannot be listed). */
  procs?: ProcsCount | null;
  /** Additive (0.11+): skill names listed more than once in the skill listing of sessions from the last 24 h. */
  skillDuplicates?: SkillDuplicate[];
  /** Additive (0.13+): the size of Clorbit's own data on disk; warn: past the warning size and not put off. */
  storage?: StorageState | null;
  scan: { done: boolean; filesTotal: number; filesDone: number };
}

/** One skill name that a session's skill listing has more than once (LiveSnapshot.skillDuplicates). */
export interface SkillDuplicate {
  name: string;
  /** The listed keys, sorted: 'name' for your own skill, 'plugin:name' for a plugin's. */
  copies: string[];
  /** The latest session that listed it, and when that session started. */
  sessionId: string;
  project: string;
  at: number;
}

export type ClorbitEvent =
  | { kind: 'tool'; ts: number; sessionId: string; agentId: string; tool: string; label: string }
  | { kind: 'spawn'; ts: number; sessionId: string; parentId: string; agentId: string; agentType: string; description: string | null }
  | { kind: 'finish'; ts: number; sessionId: string; agentId: string; parentId: string; tokens: number }
  | { kind: 'status'; ts: number; sessionId: string; status: SessionStatus; reason: string | null; code?: string | null; arg?: string | null }
  | { kind: 'text'; ts: number; sessionId: string; agentId: string; text: string }
  | { kind: 'prompt'; ts: number; sessionId: string }
  | { kind: 'compact'; ts: number; sessionId: string };

/** Names resolved by the server when an event is emitted, so old console lines stay meaningful
 *  after a session or agent is gone. Additive: SSE events and /api/events/recent carry them. */
export interface EventContext {
  project?: string | null;    // the session's project
  agentName?: string | null;  // type of e.agentId ('main' → null: the manager)
  parentName?: string | null; // spawn/finish: type of e.parentId
  automated?: boolean;        // the session is an automated run (LiveSession.kind === 'automated')
}
export type RecentEvent = ClorbitEvent & EventContext;

/** @deprecated Pre-rename alias of ClorbitEvent. */
export type FleetEvent = ClorbitEvent;

// ---------- Analytics ----------

export interface Range { from: string; to: string } // inclusive, 'YYYY-MM-DD'

export interface DailyPoint {
  date: string;
  tokens: Tokens;
  byModel: Record<string, number>;   // model → token total
  byProject: Record<string, number>; // project → token total
  sessions: number;
  subagents: number;
  toolCalls: number;
}

/** Generic ranking row. total = input + output + cacheRead + cacheWrite. */
export interface UsageRow {
  key: string;
  label: string;
  group?: string;          // e.g. the plugin of a skill, the server of an MCP tool
  tokens: Tokens;
  total: number;
  turns: number;           // API turns
  calls: number;           // tool calls / runs
  sessions: number;        // number of sessions it appeared in
  lastUsed?: number;
  extra?: Record<string, number | string>;
}

export interface AnalyticsOverview {
  range: Range;
  totals: Tokens & { total: number; sessions: number; subagents: number; toolCalls: number; compactions: number; projects: number };
  daily: DailyPoint[];
  projects: UsageRow[];
  models: UsageRow[];
  hourly: number[];                                         // 24 values: token total by hour of day
  heatmap: { weekday: number; hour: number; total: number }[]; // weekday 0 = Monday
}

export interface AttributionReport {
  range: Range;
  skills: UsageRow[];          // by attributionSkill; extra.loads = how many times Skill was invoked
  plugins: UsageRow[];         // by attributionPlugin (+ the plugin's skills/MCP)
  mcpServers: UsageRow[];      // by attributionMcpServer; extra.resultTokens
  mcpTools: UsageRow[];        // group = server
  tools: UsageRow[];           // all tools; extra.resultTokens, avgResult, maxResult
  subagentTypes: UsageRow[];   // extra.avgTokens, avgDurationMs, maxDepth
  /** Startup context. key: 'system' | 'toolDefs' | 'skills' | 'mcp' | 'deferred' | 'agents' | 'claudeMd' | 'env' | 'other'
   *  | 'hook:plugin:<name>' | 'hook:event:<name>'; label is localized; extra.perSession / perSubagent are token estimates;
   *  extra.kind is a color category (system, skills, hook, mcp, instructions, tools, agents, other); group = plugin of a hook row. */
  startupContext: UsageRow[];
  unattributedTotal: number;   // tokens without attribution (regular work)
}

export interface SessionSummary {
  sessionId: string;
  project: string;
  cwd: string;
  title: string | null;
  /** Additive (0.7+): only for a session renamed in Clorbit — the title it would have otherwise. */
  autoTitle?: string | null;
  startedAt: number;
  endedAt: number;
  model: string | null;
  effort: string | null;
  tokens: Tokens;
  total: number;
  subagents: number;
  toolCalls: number;
  compactions: number;
  durationMs: number;
}

export interface TimelineItem {
  ts: number;
  agentId: string;
  kind: 'prompt' | 'tool' | 'spawn' | 'finish' | 'text' | 'compact' | 'turn';
  label: string;
  tokens?: number;
}

export interface SessionDetail {
  summary: SessionSummary;
  tree: AgentNode;              // full tree, finished agents included (status 'done')
  timeline: TimelineItem[];     // up to the 2000 latest events
  context: { label: string; tokens: number; key?: string }[]; // startup context breakdown (estimate); key as in startupContext
  tools: UsageRow[];
  tokensSeries: { ts: number; total: number; context: number }[]; // per main-agent turn
  /** true when every transcript of the session is gone from disk (Claude Code's cleanup):
   *  summary, tree, context and tools come from stored summaries; timeline and tokensSeries are empty. */
  archived?: boolean;
}

// ---------- Skills (inventory, usage, references) ----------

export type SkillKind = 'own' | 'plugin' | 'synced' | 'project';

export interface SkillSource {
  kind: SkillKind;
  /** Map group: 'own' | 'plugin:<plugin>' | 'synced' | 'project:<family>'. */
  group: string;
  /** Short display name of the group: the plugin, the repo, 'claude.ai'. */
  label: string;
  plugin?: string;
  marketplace?: string;
  /** Plugins only: on in the user settings, or (project installs) in that project's settings. */
  enabled?: boolean;
  installs?: { scope: string; projectPath?: string }[];
  /** Projects only: the repo family (normalized origin URL, or the folder name without git). */
  family?: string;
  /** Projects only: folder names of the clones that have this skill. */
  projects?: string[];
}

export interface SkillFile { rel: string; bytes: number }

export interface SkillDef {
  /** 'own:<name>' | 'plugin:<plugin>@<marketplace>:<name>' | 'synced:<name>' | 'project:<family>:<name>'. */
  id: string;
  /** The skill's folder name. */
  name: string;
  /** How Claude Code names it: '<plugin>:<name>', 'anthropic-skills:<name>' or '<name>'. */
  qualified: string;
  source: SkillSource;
  description: string;
  /** Flat scalar frontmatter fields. */
  frontmatter: Record<string, string>;
  /** Absolute folder (the primary copy for project skills). */
  dir: string;
  /** Project skills found in several clones of one repo. */
  copies?: { dir: string; project: string }[];
  /** > 1 when the clones' SKILL.md differ. */
  variants?: number;
  /** Up to 200 files of the skill folder (no node_modules / .git), '/'-separated. */
  files: SkillFile[];
  bodyBytes: number;
  /** SKILL.md characters / 3.6. */
  tokensApprox: number;
  /** Ids of skills its .md files mention explicitly (backticks, /command, plugin:name). */
  refsOut: string[];
  /** Mentions of a known name that matched several skills. */
  unresolvedRefs?: string[];
  /** Other skills with the same folder name. */
  duplicateOf?: string[];
}

/** A skill in GET /api/skills: the inventory entry without files, plus usage in the range. */
export interface SkillRow extends Omit<SkillDef, 'files'> {
  /** Skill tool calls + slash-command runs in the range. */
  uses: number;
  sessions: number;
  /** Last use over the whole stored history; null = never. */
  lastUsed: number | null;
  /** Ids of skills that reference this one. */
  refsIn: string[];
  fileCount: number;
}

export interface SkillsReport {
  skills: SkillRow[];
  /** Skills used in the same session: [idA, idB, sessions], idA < idB, only pairs seen in ≥ 2 sessions. */
  co: [string, string, number][];
  /** Names used in the range that matched several skills and could not be told apart. */
  unattributedRuns: Record<string, number>;
  scannedAt: number;
}

export interface SkillDetail extends SkillDef {
  uses: number;
  sessions: number;
  lastUsed: number | null;
  refsIn: string[];
  /** SKILL.md text, at most 256 KB. */
  body: string;
  truncated: boolean;
  series: { date: string; uses: number }[];
}

export interface SkillFileText { rel: string; text?: string; binary?: boolean; truncated?: boolean }

// ---------- Search (⌘K) ----------

export interface SearchSession {
  sessionId: string;
  title: string | null;
  project: string;
  cwd: string | null;
  startedAt: number;
  lastTs: number;
  /** `claude --resume` can still open it: the transcript is on disk and it is not a Cowork session. */
  resumable: boolean;
}

/** GET /api/search?q= — titles, projects, ids and skill names (in memory). Without `q`: the latest interactive sessions. */
export interface SearchReport {
  sessions: SearchSession[];
  sessionsTotal: number;
  skills: { id: string; name: string; group: string }[];
}

/** A session where the words were said, with its latest mention. */
export interface SearchHit {
  sessionId: string;
  ts: number;
  role: 'user' | 'assistant';
  /** The subagent that said it; null — the main agent or you. */
  agentId: string | null;
  /** Messages of the session that match. */
  count: number;
  /** Text around the match; the matched words are between U+0001 and U+0002. */
  snippet: string;
}

/** GET /api/search/text?q= — the text of conversations. `indexing`: the index is being built, more may come. */
export interface SearchTextReport {
  hits: (SearchHit & { session: SearchSession })[];
  indexing: { done: number; total: number } | null;
}

// ---------- Clorbit's own data on disk ----------

export interface StorageState { bytes: number; warn: boolean }

/** GET /api/storage. `bytes` is what the files take; the parts and `frees` are estimates. */
export interface StorageReport {
  bytes: number;
  warnBytes: number;
  toolDays: number;
  /** The log of hook events (tool events go after `toolDays`, the rest after 90 days). */
  events: { bytes: number; rows: number };
  /** Summaries of sessions: all analytics is made of them. Never deleted by itself. */
  history: { bytes: number; sessions: number; from: number | null };
  /** The ⌘K text index; built again by the next search. */
  search: { bytes: number };
  /** Keeping tool events for `days` would free this now. */
  tools: { days: number; frees: number }[];
  /** Archived sessions (their transcripts are gone from disk) last active before `before`. */
  older: { months: number; before: number; sessions: number; frees: number }[];
}

/** POST /api/storage/clean, after the user confirmed. history: `before` and `sessions` as shown in the confirmation;
 *  if they no longer match, nothing is deleted. events: applies Settings.storage.toolDays now. */
export type StorageAction = { action: 'events' } | { action: 'search' } | { action: 'history'; before: number; sessions: number };
export interface StorageResult { ok: boolean; removed: number; freed: number; error?: 'changed' }

// ---------- Since your last visit ----------

export interface SinceSession { sessionId: string; title: string | null; project: string; status: SessionStatus; tokens: number; subagents: number; lastActivity: number }

/** GET /api/since?ts= — sessions active after `ts` (at most 14 days back). Token sums have hour precision. */
export interface SinceReport {
  since: number;
  now: number;
  /** Interactive sessions, the most tokens first; at most 8 of `sessionsTotal`. */
  sessions: SinceSession[];
  sessionsTotal: number;
  tokens: number;
  automated: { sessions: number; tokens: number };
}

// ---------- Replay (time machine) ----------

/**
 * One event of a session replay (GET /api/session/:id/replay). Timestamps are the original ones (epoch ms).
 * The list is time-ordered (see shared/replay.ts `sortReplayEvents`); the state at any moment is a pure
 * function of the list and that moment (`replayStateAt`).
 * - spawn/finish: a subagent is born (from its parent's Agent call) / returns its result (its token total);
 * - tool: a tool call of an agent (short label, as in AgentNode.currentTool); Agent calls appear as spawns;
 * - text: a short assistant text (≤ 160 chars);
 * - prompt: a user prompt of the main agent (≤ 160 chars);
 * - compact: a compaction (auto or manual, tokens before it when known);
 * - status: the session's status changed (working / waiting / idle), with a localized reason and its code;
 * - tokens: one API turn of an agent ([input, output, cacheRead, cacheWrite]); `context` = the main agent's
 *   context size after that turn (input + cacheRead + cacheWrite); on sampled lists a turn may stand for several.
 */
export type ReplayEvent =
  | { kind: 'spawn'; ts: number; agentId: string; parentId: string; agentType: string; description: string | null; model?: string | null; effort?: string | null }
  | { kind: 'finish'; ts: number; agentId: string; tokens: number }
  | { kind: 'tool'; ts: number; agentId: string; label: string }
  | { kind: 'text'; ts: number; agentId: string; text: string }
  | { kind: 'prompt'; ts: number; text: string }
  | { kind: 'compact'; ts: number; auto: boolean; preTokens: number | null }
  | { kind: 'status'; ts: number; status: SessionStatus; reason: string | null; code: string | null; arg: string | null }
  | { kind: 'tokens'; ts: number; agentId: string; t: [number, number, number, number]; context?: number };

export type ReplayEventKind = ReplayEvent['kind'];

/** GET /api/session/:id/replay — everything needed to replay a session in the galaxy. */
export interface SessionReplay {
  sessionId: string;
  project: string;
  cwd: string;
  title: string | null;
  model: string | null;
  effort: string | null;
  /** 200000 or 1000000 (from the model / [1m] / the peak context); null if unknown. */
  contextLimit: number | null;
  startedAt: number;
  /** The last event; for a live session, the moment the replay was built. */
  endedAt: number;
  /** The session's process was alive when the replay was built: it ends at "now" (see generatedAt). */
  live: boolean;
  generatedAt: number;
  /** Every transcript is gone from disk: structure only (agents, their lifetimes, hourly tokens), no fine timeline. */
  archived?: boolean;
  /** Present when the list was capped (REPLAY_MAX_EVENTS): [kept, total] per sampled kind. Structural events are never dropped. */
  sampled?: { tool: [number, number]; text: [number, number]; tokens: [number, number] };
  events: ReplayEvent[];
}

// ---------- Agent changes ("what did this agent change?") ----------

/**
 * A capped diff preview of one change. `lines` start with ' ' (context), '-' (removed) or '+' (added);
 * at most 2 context lines around the change, at most 40 lines (`more` = lines left out), each ≤ 200 chars.
 * Write and NotebookEdit previews hold only '+' lines (the old content is not in the call).
 */
export interface DiffHunk {
  ts: number;
  tool: 'Edit' | 'MultiEdit' | 'Write' | 'NotebookEdit';
  lines: string[];
  more: number;
  replaceAll?: boolean;  // Edit with replace_all: counted once
  mode?: string;         // NotebookEdit edit_mode ('replace' | 'insert' | 'delete')
}

/** A file an agent edited or wrote. Line counts come from the tool calls' inputs; failed calls are not counted. */
export interface FileChange {
  path: string;          // relative to the session's folder; outside it '~/…' or '…/<last segments>'
  name: string;          // basename
  added: number;
  removed: number;       // Write and NotebookEdit add lines only (the replaced content is unknown)
  edits: number;         // successful Edit / MultiEdit / Write / NotebookEdit calls
  failed: number;        // calls whose result was an error (denied, old_string not found, …)
  reads: number;         // successful Read calls of the same file
  lastTs: number;        // last successful change (or last failed attempt when none succeeded)
  /** Written whole by Write: 'created' / 'overwritten' as Claude Code reported it, 'written' when unknown. */
  write: 'created' | 'overwritten' | 'written' | null;
  hunks: DiffHunk[];     // the newest ≤ 8 previews, oldest first
  hunksDropped?: number; // older previews left out
  agents?: string[];     // session-wide view: agents that changed the file ('main' or subagent ids)
}

/** A file the agent only read. */
export interface FileRead { path: string; name: string; count: number; lastTs: number }

/**
 * One step of an agent, oldest first: a tool call (its result folded in: pending / ok / error), a spawn (Agent call)
 * or a short assistant text (≤ 160 chars). Labels are like AgentNode.currentTool ('Edit orders.ts', 'Bash: pnpm test').
 */
export interface AgentStep {
  ts: number;
  kind: 'tool' | 'spawn' | 'text';
  label: string;
  tool?: string;
  status?: 'pending' | 'ok' | 'error';
  endTs?: number;        // when the result arrived
}

/** GET /api/session/:id/agent/:agentId/changes — agentId is a subagent id, 'main', or 'all' (whole session, files only). */
export interface AgentChanges {
  sessionId: string;
  agentId: string;
  cwd: string | null;
  /** Changed files: successful ones newest first, then files whose every attempt failed; at most 300. */
  files: FileChange[];
  filesTotal: number;
  /** Files only read, newest first; at most 30. */
  reads: FileRead[];
  readsTotal: number;
  /** Over files with at least one successful change. */
  totals: { files: number; added: number; removed: number; edits: number; failed: number };
  /** The last ≤ 200 steps, oldest first ('all': none). */
  steps: AgentStep[];
  stepsTotal: number;
  generatedAt: number;
  /** The transcript is gone from disk: nothing to show. */
  archived?: boolean;
}

/**
 * A recommendation ("insight"): what is wrong, the evidence, and what to do about it.
 * The Insights page shows all of them; every analytics tab shows the ones whose `pages` include it.
 * Fields after `estSavingTokens` are additive (0.4+): older servers do not send them.
 */
export interface Insight {
  /** Stable per rule and target set (e.g. 'unused-plugins:1a2b3c4d'): a hidden card stays hidden until its targets change. */
  id: string;
  severity: 'info' | 'warn' | 'high';
  title: string;
  detail: string;
  evidence: string[];
  fix?: string;            // a concrete action / config snippet to copy
  /** Tokens for sorting and the Insights total: `saving.period` when present. */
  estSavingTokens?: number;
  /** Analytics tabs that show this card in their Recommendations strip (the Insights page shows every card). */
  pages?: InsightPage[];
  /** 'history': the rule looks at the whole stored history (e.g. "unused for 30+ days"), not the selected range. */
  scope?: 'range' | 'history';
  /** Estimated savings (tokens, estimated from text length). */
  saving?: InsightSaving;
  /** The concrete items the card is about (plugins, skills, servers…), used by the item list and the prompts. */
  targets?: InsightTarget[];
  /** Ready-to-paste prompts for a Claude Code session, in the request's language. Clorbit itself never changes anything. */
  prompts?: InsightPrompts;
  /** The tab whose recommendations handle this card's items (the card links there instead of repeating them). Additive (0.4+). */
  seeAlso?: InsightPage;
}

/** A recommendation the user marked as done (Settings.recommendations.applied). */
export interface AppliedRecommendation {
  id: string;
  /** When it was marked (epoch ms). */
  at: number;
  /** The card's title then, to show it after the card is gone. */
  title: string;
  /** Keys of the card's targets (agent types, tools…), when the measurement is about them. */
  targets?: string[];
}

/** startup / subStartup: median startup context of a session / subagent, tokens; topModel: the share of those agents' tokens
 *  on a top model; rebuilds: tokens written to the cache again after breaks, per active day; compactions: auto-compactions
 *  per active day; bigResults: tokens of huge tool results per active day; rereads: repeated reads per session; errors:
 *  share of failed calls. */
export type AppliedMetric = 'startup' | 'subStartup' | 'topModel' | 'rebuilds' | 'compactions' | 'bigResults' | 'rereads' | 'errors';

/** GET /api/insights/applied: the two weeks before the mark against everything since (interactive sessions). */
export interface AppliedResult {
  id: string;
  title: string;
  at: number;
  metric: AppliedMetric | null;
  /** collecting: fewer than `need` sessions (or active days) since; unmeasured: nothing to compare. */
  status: 'better' | 'same' | 'worse' | 'collecting' | 'unmeasured';
  before: number | null;
  after: number | null;
  have: number;
  need: number;
}

/** The analytics tabs a recommendation can be shown on. */
export type InsightPage = 'skills' | 'mcp' | 'startup' | 'tools' | 'subagents' | 'sessions' | 'overview' | 'limits' | 'session';
export const INSIGHT_PAGES: InsightPage[] = ['skills', 'mcp', 'startup', 'tools', 'subagents', 'sessions', 'overview', 'limits', 'session'];

/**
 * Estimated savings of a recommendation. All values are tokens (estimates from text length).
 * - perSession / perSubagent: startup context removed from every new main session / subagent;
 * - period: total over `days` days. basis 'projection' = the observed rate (sessions and subagents per day,
 *   over the last 30 days of history) × `days`; basis 'range' = what the selected range actually cost;
 * - pctStartup: perSession as a share (0..1) of the average startup context of a session.
 */
export interface InsightSaving {
  perSession?: number;
  perSubagent?: number;
  period?: number;
  days?: number;
  basis?: 'projection' | 'range';
  pctStartup?: number;
  /** Waiting time (ms) the change would have saved over `days` (permission prompts you always approve). Additive (0.4+). */
  waitMs?: number;
  /** Share (0..1) of the targets' cost the change would save, from relative model prices (a cheaper subagent model);
   *  `period` is then that share of their tokens ("tokens' worth"), not tokens removed. Additive (0.4+). */
  costShare?: number;
  /** Percentage points (0..100) of a subscription window the levers would free by its reset (the limits panel;
   *  an estimate that re-expresses other cards' savings, so it never adds to the Insights total). Additive (0.4+). */
  windowPct?: number;
  /** The window `windowPct` is about. Additive (0.4+). */
  window?: LimitWindow;
}

/** One concrete item of a recommendation. */
export interface InsightTarget {
  /** Exact identifier used in commands: 'superpowers@claude-plugins-official', a skill name, a folder path… */
  key: string;
  /** Display name. */
  label: string;
  kind?: 'plugin' | 'skill' | 'ownSkill' | 'mcp' | 'file' | 'hook' | 'tool' | 'rule' | 'agent' | 'session' | 'other';
  /** Last use (epoch ms) across the whole history; null = never used; absent = not applicable. */
  lastUsed?: number | null;
  /** Context tokens this item adds to every session (estimate). */
  tokensPerSession?: number;
  /** A short extra fact, e.g. "4 of 5 skills unused" or "also in plugin x". */
  note?: string;
}

/** Two prompt variants: `all` — Claude performs every change and reports; `ask` — Claude asks about each item first. */
export interface InsightPrompts {
  all: string;
  ask: string;
}

// ---------- Settings & notifications ----------

/** Events Clorbit can notify about. */
export type NotifyEventType =
  | 'session_waiting'   // a session waits for you: permission prompt / question
  | 'session_done'      // the main agent finished its turn (answer ready)
  | 'subagent_finished'
  | 'subagent_spawned'
  | 'compaction'
  | 'context_high'      // context fill crossed 85%
  | 'limit_high'        // subscription 5 h or 7 d window crossed 80%
  | 'limit_forecast'    // the forecast says the 5 h window runs out well before its reset
  | 'limit_hit'         // a session's request was refused by a subscription limit (0.10+)
  | 'cache_expiring'    // an idle or waiting session's 1 h prompt cache expires in 5 min (0.10+)
  | 'storage_large'     // Clorbit's own database passed the warning size (0.13+)
  | 'skill_duplicate';  // a new session's skill listing has the same skill name more than once (0.11+)

export const NOTIFY_EVENTS: NotifyEventType[] = ['session_waiting', 'session_done', 'subagent_finished', 'subagent_spawned', 'compaction', 'context_high', 'limit_high', 'limit_forecast', 'limit_hit', 'cache_expiring', 'storage_large', 'skill_duplicate'];

export type NotifyChannel = 'sound' | 'browser' | 'toast' | 'system';

/** Channels per event. `system` is shown by the server itself (osascript / notify-send). */
export interface NotifyRule {
  sound: boolean;
  browser: boolean;
  /** Browser notification only while the Clorbit tab is hidden. */
  browserHiddenOnly: boolean;
  toast: boolean;
  system: boolean;
}

export type SoundTheme = 'orbit' | 'minimal' | 'retro';
export const SOUND_THEMES: SoundTheme[] = ['orbit', 'minimal', 'retro'];

export interface Settings {
  notifications: Record<NotifyEventType, NotifyRule>;
  sound: { enabled: boolean; volume: number; theme: SoundTheme }; // volume 0..1
  dnd: {
    enabled: boolean;                                         // silence now (until turned off)
    quietHours: { enabled: boolean; from: string; to: string }; // local 'HH:MM'; may cross midnight
    mutedUntil: number | null;                                // "mute for 1 h" from a toast (epoch ms)
  };
  /** showAutomated: automated sessions (claude -p, SDK, CI) are separate stars and may notify;
   *  off (default) — they join their project's cluster, are grouped in the console and never notify.
   *  showCowork (0.7+, default on): the Claude desktop app's Cowork sessions are drawn in the galaxy. */
  interface: { lang: 'en' | 'uk'; autoTour: boolean; reduceMotion: boolean; showAutomated: boolean; showCowork: boolean };
  /** Galaxy layout. gravity: working and waiting sessions drift to the centre (default on).
   *  pins: bodies the user dragged into place, keyed 'star:<project>:<sessionId>' or 'cluster:<project>';
   *  positions are fractions (0..1) of the galaxy's width and height, so they do not depend on the screen.
   *  A PUT replaces the whole pins map (that is how a pin is removed); at most MAX_PINS (shared/settings.ts). */
  layout: { gravity: boolean; pins: Record<string, LayoutPin> };
  /** Recommendations. unusedDays: "consider unused after N days" (RECOMMEND_DAYS in shared/settings.ts);
   *  dismissed: ids of hidden recommendations (a PUT replaces the whole list; at most MAX_DISMISSED). Additive (0.4+).
   *  applied (0.12+): recommendations marked as done, replaced as a whole too (at most MAX_APPLIED). */
  recommendations: { unusedDays: number; dismissed: string[]; applied: AppliedRecommendation[] };
  /** "Open in terminal": which app hosts the sessions ('auto' detects it per session; 'off' hides the button). Additive (0.6+). */
  terminal: { app: TerminalChoice };
  /** Which app "Open in editor" uses for skill files. */
  editor: { app: EditorChoice };
  /** Clorbit's own data (0.13+). toolDays: how long tool events of the hook log are kept (TOOL_DAYS in shared/settings.ts);
   *  snoozedMb: the database size at which the size warning was put off (0 = never). */
  storage: { toolDays: number; snoozedMb: number };
  /** Names you gave sessions in Clorbit, by session id (Additive, 0.7+). Kept in Clorbit's own database — never written to
   *  ~/.claude; a PUT replaces the whole map (at most MAX_SESSION_NAMES, see shared/settings.ts). */
  sessionNames: Record<string, string>;
}

/** A pinned body's position: fractions of the galaxy's width and height. */
export interface LayoutPin { x: number; y: number }

const rule = (sound: boolean, browser: boolean, toast: boolean, browserHiddenOnly = false): NotifyRule => ({ sound, browser, browserHiddenOnly, toast, system: false });

/** Defaults: waiting → sound + browser + toast; done → sound + toast + browser when the tab is hidden;
 *  a finished subagent → a soft sound; everything else off; system notifications off. */
export const DEFAULT_SETTINGS: Settings = {
  notifications: {
    session_waiting: rule(true, true, true),
    session_done: rule(true, true, true, true),
    subagent_finished: rule(true, false, false),
    subagent_spawned: rule(false, false, false),
    compaction: rule(false, false, false),
    context_high: rule(false, false, false),
    limit_high: rule(false, false, false),
    limit_forecast: rule(true, false, true),
    limit_hit: rule(true, true, true),
    cache_expiring: rule(false, true, true, true),
    storage_large: rule(false, true, true, true),
    skill_duplicate: rule(false, false, true),
  },
  sound: { enabled: true, volume: 0.6, theme: 'orbit' },
  dnd: { enabled: false, quietHours: { enabled: false, from: '22:00', to: '08:00' }, mutedUntil: null },
  interface: { lang: 'en', autoTour: false, reduceMotion: false, showAutomated: false, showCowork: true },
  layout: { gravity: true, pins: {} },
  recommendations: { unusedDays: 30, dismissed: [], applied: [] },
  terminal: { app: 'auto' },
  editor: { app: 'auto' },
  storage: { toolDays: 14, snoozedMb: 0 },
  sessionNames: {},
};

/** GET /api/about — read-only facts for the Connection section of the settings panel. */
export interface AboutInfo {
  version: string;
  dataDir: string;
  hooks: { pluginEnabled: boolean; eventsReceived: boolean; lastEventAt: number | null };
  limits: { capture: boolean; updatedAt: number | null };
  store: { enabled: boolean; fileSummaries: number; archived: number; hookEvents: number; limits: number };
  /** Whether the server can show system notifications on this machine. */
  system: { available: boolean; tool: 'osascript' | 'notify-send' | null; platform: string };
  /** Additive (0.3+): the subscription plan; null without a signed-in subscription. */
  plan?: Plan | null;
  /** Additive (0.9+): editors installed on this machine (macOS), for Settings → Editor. */
  editors?: EditorApp[];
}

// Endpoints (all GET except /api/hook, PUT /api/settings, POST /api/notify/test and the POSTs to sessions, skills and procs). Every GET accepts `lang=en|uk` (default en):
//   /api/health                                 → HealthInfo (identifies a running Clorbit; used by the CLI)
//   /api/live                                   → LiveSnapshot
//   /api/events                                 → SSE, each message is data: ClorbitEvent (& EventContext)
//   /api/events/recent?limit=                   → RecentEvent[] (oldest first; the last ≤ 500 console-worthy events, in memory)
//   /api/analytics/overview?from&to             → AnalyticsOverview
//   /api/analytics/attribution?from&to          → AttributionReport
//   /api/analytics/sessions?from&to&project     → SessionSummary[]
//   /api/session/:id                            → SessionDetail
//   /api/session/:id/replay                     → SessionReplay (time-ordered replay events; archived sessions: structure only)
//   /api/session/:id/agent/:agentId/changes     → AgentChanges (files changed + recent steps; agentId 'main', a subagent id or 'all')
//   /api/insights?from&to[&page][&unusedDays][&session]
//                                               → Insight[] (page: an InsightPage — only cards for that tab, unknown → [];
//                                                 'overview': the best cards of every tab, ranked by savings (pickOverview);
//                                                 'session' with session=<id>: that session's own cards over its whole
//                                                 span (from/to ignored); unusedDays: overrides
//                                                 Settings.recommendations.unusedDays, 7..365)
//   /api/insights/applied                       → AppliedResult[] (recommendations marked as done: before and after)
//   /api/limits/history?from&to                 → LimitsPoint[] (from/to: 'YYYY-MM-DD' or epoch ms; default last 7 days)
//   /api/limits/forecast                        → LimitsForecast (source 'none' without the status-line capture)
//   /api/debug/scan, /api/debug/db              → diagnostics (scan stats; SQLite row counts, size, archived files)
//   POST /api/hook                              → accepts Claude Code hook JSON (stored in SQLite, 90-day retention)
//   /api/settings                               → Settings (defaults merged with what was saved)
//   PUT /api/settings                           → body: a (partial) Settings; validated, clamped, unknown keys dropped → Settings
//   /api/about                                  → AboutInfo
//   /api/skills?from&to                         → SkillsReport (every skill on disk with usage in the range)
//   /api/skills/:id?from&to                     → SkillDetail (404 for an unknown id)
//   /api/skills/:id/file?rel=                   → SkillFileText (rel must be one of the skill's files)
//   POST /api/skills/:id/open                  → SkillOpenResult (body SkillOpenRequest; a local page only)
//   /api/search?q=                              → SearchReport (sessions by title/project/id, skills; no q: recent sessions)
//   /api/search/text?q=                         → SearchTextReport (what was said in sessions; starts the search worker)
//   /api/since?ts=                              → SinceReport (what happened after `ts`)
//   /api/storage                                → StorageReport (what Clorbit's own data takes and what can be freed)
//   POST /api/storage/clean                     → StorageResult (body StorageAction; a local page only, after a confirmation)
//   POST /api/notify/test                       → shows one test system notification ({ ok, error? })
//   /api/procs                                  → ProcsReport (processes started by sessions; macOS and Linux)
//   POST /api/procs/stop                        → ProcStopResult (body ProcStopRequest; a local page only; sent only
//                                                 after the user confirmed the stop in the UI)

/** GET /api/health — cheap identity check used by `clorbit status|start|stop`. */
export interface HealthInfo {
  app: 'clorbit';
  version: string;
  pid: number;
  port: number;
  dataDir: string;
  uptimeMs: number;
}
