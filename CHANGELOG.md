# Changelog

All notable changes to Clorbit are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## Unreleased

### Added

- **Storage settings.** What Clorbit's own data takes on disk, how long tool events are kept (7, 14, 30 or 90 days), and manual cleanups with a confirmation: session history older than 3 or 6 months, 1 or 2 years, and the search index. History is never deleted by itself.
- **A warning when the data has grown past 500 MB:** a red card that stays, with what can be freed and how much. It deletes nothing; "Later" puts it off until another 100 MB.

### Changed

- **The database is several times smaller.** Tool events of the hooks, nearly all of its volume, are kept for 14 days instead of 90 and store only the fields Clorbit reads; the file shrinks when data is deleted. A 535 MB database became 125 MB, with the same waiting times and permission hints. The first cleanup runs a minute after the update.

## 0.12.0

### Added

- **Search everything (⌘K / Ctrl+K).** One box over pages, sessions (title, project, id), skills and what was said in conversations — your prompts and the agents' answers. Enter opens the session; ⌘↵ copies `cd <folder> && claude --resume <id>`, which the Session page now offers too. The text index is built the first time you search, by a worker that stops after 5 minutes without a search, so Clorbit costs nothing extra while you are not searching.

- **"Waiting for you" queue.** Click "2 waiting" in the galaxy's status bar (or the orange counter on the analytics pages, or find it with ⌘K): every session that needs you in one list, the longest wait first, with what it asks — the command, or the text of its question — and "Open in …" for its terminal. Below it, sessions whose answer is ready, the nearest cache expiry first.
- **Since your last visit.** After half an hour without a click in Clorbit a quiet card, and the queue panel, say what happened meanwhile: which sessions worked, how many tokens and subagents, how many automated runs.
- **Help for a pause.** A paused session with 50K+ tokens of context shows what coming back costs once its prompt cache expires (from the model's cache prices) and offers two prompts to copy: a `/compact` with a focus while the cache is warm, and a **handoff** for a new session — the goal, your last requests, the changed files and the last answer, put together by Clorbit without a single token from the old session. In the session panel, the waiting queue and on the Session page.
- **Did it help?** A recommendation has a **Done** button: the card goes away for 30 days (also the ones that look at the last 30 days of history and used to hang around after the fix), and the Insights page compares the number it was about — startup context, rewrites after breaks, compactions, the share of agents on a top model… — in the two weeks before with everything since.

### Changed

- **Analytics tabs show their data first.** The recommendations of a tab are folded into one line — how many, what they would save, the first one's title — and open with a click; the choice is remembered. The data used to start below the first screen on most tabs.
- **Analytics tabs open faster while agents work.** The cards built from hook events read only the events they need instead of the whole log, only on the tabs that show them, and are refreshed at most every 5 minutes (they describe days of history). On a log of 390K events this takes about 0.3 s instead of 2 s, and no longer after every new event.

### Fixed

- **A malformed request target no longer stops the server.** A request for `//` threw outside the error handling and ended the process; any page open in the browser could cause it. It now gets a 400, as do malformed escapes in session ids (they were a 500).
- **Requests addressed to another host name are refused.** A web site that points its own domain at 127.0.0.1 (DNS rebinding) could read the local API; the server now answers only `127.0.0.1`, `localhost` and `[::1]`.
- **Claude Opus 5.6 is priced as $4 per million input tokens** (it fell back to $5), so the saving of moving read-only subagents to Sonnet is no longer overstated.

## 0.11.0

### Added

- **Duplicate skill notification.** When a new session's skill listing has a skill name more than once (a plugin's skill next to your own, or two plugins with one name), Clorbit shows a quiet card once per name; clicking it opens Skills → Tokens with the recommendation. It reads the listing Claude Code already writes at the start of each session: no new hook and no check at install time. On by default as an in-app card only; sound, browser and system notifications can be turned on in Settings. The demo shows one 40 s after it starts.

## 0.10.0

### Added

- **Processes.** A new **Processes** tab lists what your sessions started and left running — dev servers, watchers, wait loops — with what each is, where it runs, which session started it (and whether it is still alive), ports, age, memory and CPU; the tab counts the ones whose session has ended. **Stop** asks for confirmation, then stops the whole process tree (SIGTERM, SIGKILL after 3 s). The server stops only a group from its own list whose pid still has the same start time. macOS and Linux. Ported from `cdp procs`.
- **Prompt-cache timer.** A session that is not working shows in its galaxy panel how long its prompt cache lasts (1 h on subscriptions, 5 min with an API key), and once it has expired, how much context the next turn writes again. A new notification, **Cache expiring**, warns 5 minutes before a 1-hour cache with 50K+ tokens of context expires.
- **Limit hits.** A request refused by a subscription limit (Claude Code's "You've hit your … limit") is now seen: the session's status says so, its panel shows the window and when it resets, and the new **Hit a limit** notification fires once per hit. Such a turn is no longer reported as "Answer ready".

### Changed

- **Clorbit only shows.** The "read-only dashboard" wording is replaced: Clorbit does nothing on its own, and each action (open a terminal, open a file, stop a process) runs only when you press its button; stopping asks first. It still never writes to `~/.claude`.
- Transcript summaries are re-read once (summary v12) to pick up the prompt-cache TTL and limit hits.

## 0.9.0

### Added

- **Profile menu.** The round profile button (galaxy, analytics, time machine) opens a small menu instead of the settings panel: **Settings…**, **Language** (EN | UK), and on the galaxy **Cowork** (when there are Cowork sessions), **Auto tour** and **How to read the galaxy**, plus the Clorbit version. The language switch and the galaxy's Tour, Cowork and `?` buttons left the top bars. Arrow keys move through the menu, Esc closes it and returns focus to the button.
- **Skills map.** The Skills page has a **Map** view: every skill is a star sized by its runs in the period, coloured by its source. **Constellations** group skills by source in capsules laid out by a deterministic, label-aware layout (callers above the skills they use, no two labels or groups overlapping; wheel or +/− to zoom, drag to move, quiet labels hidden when zoomed far out); **Ring** puts them on one circle. Links: **References** (arrows), **Used together** (dashed) or **Both**. Hovering a star lights up its links and dims the rest; clicking it opens its **orbit** — what it uses on the inner orbit, what uses it on the outer one, arrows labelled "uses", "use each other" or "together in N sessions" — with the skill's details beside it; click a neighbour to move there. Disabled plugins' skills are hollow. `?map=`, `?links=` and `?skill=` keep the state in the link.
- **Skill inventory and usage API.** The server reads every skill on disk: your own (`~/.claude/skills`), the ones synced from claude.ai (`~/.claude/skills/synced`), plugin skills (only the install paths recorded in `installed_plugins.json`) and project skills (`<project>/.claude/skills` of every folder your sessions ran in; clones of one repo, told apart by their `origin`, merge into one skill with its copies). `GET /api/skills`, `/api/skills/:id` and `/api/skills/:id/file` return them with usage in the range, explicit references between skills (a name in backticks, `/name` or `plugin:name` in their `.md` files), skills used in the same sessions, and the instructions and files read-only. A name that several skills share is counted by the folder the session ran in (your own skill first, as Claude Code does).
- **Skills page.** The "Skills & plugins" tab is now **Skills**, with a **Library** next to the former token view (**Tokens**). The library lists every skill on disk with search, a source filter (own, plugins & claude.ai, projects) and sorting; a skill's page has its uses, sessions and last use, a per-day strip, **Used by** / **Uses** (explicit mentions in instructions) and **Used together** (same sessions, dashed — not a dependency), its instructions rendered (safe Markdown, no HTML) with the frontmatter, and its files in a read-only viewer. **Open in editor**, **Reveal in Finder** and **Copy path** take you to the file; **Settings → Editor** picks the app (Auto: VS Code, Cursor, Zed, Sublime Text, else the system default). Old links to the tab keep working; `?view=`, `?skill=`, `?src=`, `?sort=` and `?q=` make every state linkable.
- **Slash-command runs count as skill use.** Running a skill as `/name` is now counted next to the Skill tool calls (summary version 11; transcripts are re-read once), so a skill you only start by hand is no longer reported as unused.

## 0.8.0

### Added

- **Close a panel with ×.** The galaxy's side panels (a session, a subagent, a cluster; also in the time machine) have a small × in the top right corner that stays in view while the panel scrolls. It does what clicking the focused body again does: a session or cluster panel closes and the camera goes back to the whole galaxy, a subagent's panel goes up to its parent. Esc still works too.
- **Pin back after an unpin.** Right after a star or cluster is unpinned (the panel's **Unpin**, a double-, right- or Alt-click), its panel shows "Unpinned · **Pin back**", which pins it again exactly where it was. Only the last unpin is remembered; "Reset layout" clears all pins without one.

## 0.7.0

### Added

- **Rename a session.** A pencil next to the title in a session's galaxy panel and on its Session page (double-clicking the title works too) gives the session a name of your own: Enter saves, Esc cancels, an empty name or **↺ original** brings the title back. The name shows up everywhere in Clorbit (star labels, cluster lists, the Sessions table — searchable by both names —, insights, replays) at once, is saved with the settings (`sessionNames`, in Clorbit's database) and is never written to `~/.claude`. Titles set with Claude Code's `/rename` (`custom-title` records) are now read too and win over the generated `ai-title`. Renamed sessions carry `autoTitle` — the title they would have otherwise — in `/api/live` and the session APIs (additive).
- **Cowork sessions of the Claude desktop app.** Each Cowork session runs Claude Code with a config folder of its own (`~/Library/Application Support/Claude/local-agent-mode-sessions/…/local_<id>/.claude`), and Clorbit now scans those transcripts next to `~/.claude/projects`: they appear in the galaxy, the console, analytics, insights and replays. A Cowork session carries the title the desktop app shows (renames there are picked up), a "Cowork" tag in its panel, and the folder it was given as its project (or *Cowork*). Without a process to watch it counts as running while it was active in the last 15 minutes and not archived. The **Cowork** button in the galaxy's top bar (also Settings → Interface → "Show Cowork sessions in the galaxy") hides them from the galaxy; analytics keeps counting them. `CLORBIT_COWORK_DIR` points elsewhere or (`off`) turns them off. `/api/live` sessions carry `source: 'cowork'` and the snapshot a `cowork` flag (additive). Only the title, the first folder and the archived flag are read from the desktop's metadata files.

## 0.6.0

### Added

- **Open in terminal.** A waiting card, a session's panel in the galaxy and its Session page have an "Open in Warp / iTerm2 / …" button that brings the session's own terminal tab to the front. Warp switches by its `warp://session/…` link, iTerm2 and Terminal by tty (AppleScript), WezTerm and kitty (with remote control) by their CLIs, and a session inside tmux gets its pane selected before the terminal tmux is attached in comes up. Ghostty, Alacritty, VS Code, Cursor, Windsurf and any other macOS app are brought to the front by their bundle id. **Settings → Terminal** picks the app when the detection is wrong (or hides the button) and shows what was detected for the running sessions. Live sessions in `/api/live` carry a `terminal` field (additive).

## 0.5.0

### Added

- The browser tab shows what needs you: an orange badge with the number of sessions waiting for you on the favicon (9+ above nine) and `(2) Waiting for you · Clorbit` in the title; a small blue dot while agents work. It follows status events at once and counts the same sessions as notifications: live ones, automated runs only when they are shown as separate stars.
- A favicon: the Clorbit star with its orbit and a violet planet, as an SVG for modern browsers, a `favicon.ico` (16/32/48 px, with a thicker orbit that stays readable in a tab) and a 180 px `apple-touch-icon.png`.

## 0.4.1

### Fixed

- A session running a long command (tests, a build) is no longer shown as "Probably waiting for permission". Claude Code writes its own status to `~/.claude/sessions/<pid>.json` — `waiting` exactly while a dialog is on screen, including a subagent's permission prompt that the main session shows — and Clorbit now trusts it for the session, the star and every planet. The reason comes from Claude Code's `waitingFor` and the call still pending (`Waiting for permission: Bash`, `Waiting for your reply`, …). Hooks only refine the reason now: a `PermissionRequest` that stays the last hook while an approved command runs no longer keeps the session orange. The old guess (a call without a result for over 10 s) is kept only for Claude Code versions that don't write a status.

## 0.4.0

### Added

- **Recommendations on the Skills & plugins tab.** A strip of up to four cards at the top of the tab: enabled plugins you have not used for 30+ days (by their last use across the whole stored history, archived sessions included; never-used plugins count from when they first appeared), plugins whose SessionStart hook loads context into every session while they are used in only some projects (disable globally, enable locally where used), plugins most of whose skills are unused, your own skills unused for 30+ days (moved to `~/.claude/skills-disabled/`, never deleted) and skill names listed more than once. Each card shows the evidence, the items with their last use, and the estimated savings: context tokens per session and per subagent, ≈ tokens over 30 days and the share of the startup context, computed from measured listing sizes and your observed sessions and subagents. **Copy prompt** has two variants to paste into a Claude Code session: **Ask me** (Claude asks about each item, one at a time, ideally with AskUserQuestion) and **Do it all**; both name the exact plugins, skills and commands (`claude plugin disable <name>@<marketplace> --scope user`), ask Claude to back up every settings file it edits and to report how to undo, and follow the UI language. Clorbit itself still changes nothing. **Hide** dismisses a card (saved with the settings; "N hidden · show" brings it back). Settings → Recommendations: "Consider unused after N days" (default 30) and "Show all again". Demo mode has a believable set.
- **Recommendations on the MCP and Startup context tabs.** MCP: connected servers you have not used for 30+ days (whole history), each with the step for where it is configured — `claude mcp remove <name> --scope user` (or `--scope local` in the project) for `~/.claude.json`, `disabledMcpjsonServers` in the project's `.claude/settings.local.json` for a `.mcp.json` server, disabling the plugin when the whole plugin is unused (otherwise a question), and for claude.ai connectors a manual step on claude.ai → Settings → Connectors, or `"disableClaudeAiConnectors": true` when none of them is used; servers that keep failing to connect, need sign-in, or whose calls mostly error (re-authenticate or fix, never automatic); servers whose results are often over 20K tokens (tips per kind: browser, GitHub, Figma, others), shown on the MCP and Tools tabs; user-wide servers used in only some projects (copied to those projects with `claude mcp add-json … --scope local`, then removed from the user scope). Savings count an MCP server's instructions and its tool list: with tool search on only tool names are loaded at the start, and that is what is counted. Startup context: CLAUDE.md, CLAUDE.local.md and rules files over 2K tokens (compress without losing meaning, move rarely needed parts into files read on demand — not @imports, which load at startup too; savings are an estimated 40%), an auto-memory index over 1K tokens (consolidate; outdated memories go to an archive folder), hooks from your settings that print context at every start (a review), the skill listing card now points to Skills & plugins with what its cards would save, and the startup total shows what subagents pay again. Every prompt backs up the files it edits (`~/.claude.json`, settings, CLAUDE.md) and the only removal it allows is `claude mcp remove`, with the server's JSON kept for undo. Demo mode has a believable set for both tabs.
- **Recommendations on the Tools and Subagents tabs.** Tools: permission prompts you keep approving (from Clorbit's hook events) become precise allow rules — read-only commands (`Bash(git status *)`, `Bash(rg *)`), test / lint / type-check / build runners (`Bash(pnpm test *)`, `Bash(pnpm run typecheck *)`), `WebFetch(domain:…)`, folder-scoped `Read(~/…/**)` and read-only MCP tools — in the user settings when seen in several projects, otherwise in the project's `.claude/settings.local.json`; never a broad rule such as `Bash(*)` and never anything that deletes, moves, pushes, installs, downloads or runs arbitrary code (a denylist in code, with tests). The saving is waiting time ("≈ 42 min of waiting in this period"): from each prompt to the tool's result, minus how long the same call takes without a prompt. The "agents waited for you" card points to it instead of repeating the rules. Also: files read 3+ times within one context (a short note in the project's CLAUDE.md for a file re-read session after session, otherwise a review; savings from the measured re-read tokens), huge results of Bash and other built-in tools (an "Output hygiene" section in your CLAUDE.md, one tip per item, so "Ask me" lets you pick), and built-in tools that often fail, with the common reasons (a failing command or a declined call is not a tool failure). Subagents: read-only and search-type agent types (no edits, mostly Read / Grep / Glob / WebFetch) that run on Opus or Fable — `model: sonnet` in the agent's own file, a CLAUDE.md line asking to start built-in ones with `model: "sonnet"` (the Agent call takes a model per call; for Explore a user agent of the same name also works), a review for plugin agents; the saving is a share of their cost from relative API prices (Opus 5.5 → Sonnet 5.5 ≈ −50%), labelled an estimate. Many short subagents whose tokens are mostly their own startup context (batch small tasks; points to Startup context), bursts of 30+ subagents within 10 minutes or nesting 3 levels deep (a review naming the session), and agent types that often fail or get stopped. Demo mode has a believable set for both tabs.
- **Recommendations on the Sessions tab, the Overview, the limits panel and the Session page.** Sessions: sessions resumed after a break whose next turn wrote the whole context to the cache again (measured from cache writes after the gap — a break after which the cache was still warm is not counted; the saving leaves out the startup context a fresh session writes anyway; advice: /compact or /clear before stepping away, start fresh after a long break), frequent auto-compactions (one CLAUDE.md line for long tasks: keep a plan file, suggest /compact with a focus or /clear instead of waiting), sessions that keep running with the context over 85% full, a raised effort (xhigh, max) on simple prompts (a review without a saving; "high" is never flagged), automated runs (`claude -p`, SDK, schedules) that use a large share of tokens, and days with a low cache hit rate with their likely causes from the data (breaks that expired the cache, model switches, compactions, many new sessions and subagents). The **Overview** shows the three best cards of every tab, ranked by savings, each with its tab's badge and a link there. The **limits panel** says when the week (or a 5-hour window, where the plan has one) runs out before its reset, what eats it (projects, main sessions vs subagent types, models, weighted like the limits) and which recommendations would free the most of it, as a share of the window (an estimate); otherwise the weekly pace ("on pace to finish at ≈ 63%"). Plans with only a weekly limit never get a 5-hour card. Without a limits source, the Insights page has a card that explains `/clorbit statusline` (a preview; nothing changes until you apply it yourself). The **Session page** runs the same rules over that one session: its compactions, cache rebuilds after breaks, a nearly full context, files it read again and again, its huge outputs and read-only subagents on a top-tier model, each linking to the rule's tab. Demo mode has a believable set for every new strip.
- The **Insights page** filters by tab (chips with counts), shows each card's tab, sorts by savings and adds up only the cards' own token savings (cards that point to another card's fix, diagnosis cards and limits cards are left out, so nothing counts twice); waiting time for permission prompts is shown apart.
- The scanner records, per day, cache rebuilds after an idle gap and after a model switch, turns with the context over 85% of a 200K / 1M window, the context size at auto-compactions and prompt rounds by effort level (simple ones apart). The summary version is now 9, so transcripts are re-parsed once on the next start; archived summaries of older versions keep working without these facts.
- API (additive): `GET /api/insights?page=session&session=<id>` (that session's cards over its whole span), `page=overview` (the best cards of every tab, by savings); `InsightSaving.windowPct` and `window`; `shared/insights.ts` (`pickOverview`, `bySavings`, `insightTotals`, `homePage`).
- The scanner records tool errors by kind (`ToolAgg.errKinds`: text not found, file not read, blocked, timeout, non-zero exit, …; no error text is kept), how each subagent ended (`SpawnInfo.res` from the Agent call's result, `FileSummary.taskEnds` from background task notifications), and the subagent meta's `isBuiltIn` and launch model; the summary version is now 8 (transcripts are re-parsed once; archived summaries keep working).
- API (additive): `InsightSaving.waitMs` and `costShare`; `InsightTarget.kind` `'tool'`, `'rule'`, `'agent'`, `'session'`.
- The scanner also records MCP tool definitions and deferred tool names per server, instruction files by path, MCP servers reported as failed or needing sign-in, and tool results flagged as errors; the summary version is now 7 (transcripts are re-parsed once). The names of configured MCP servers are read from `~/.claude.json` and a project's `.mcp.json` (names only).
- API (additive): `Insight.seeAlso`; `InsightTarget.kind` `'file'` and `'hook'`.
- The scanner records the skill listing per skill (`FileSummary.skillsByName`); the summary version is now 6, so transcripts are re-parsed once on the next start. Archived summaries of the previous version keep working as they are.
- API (additive): `Insight.pages`, `scope`, `saving`, `targets`, `prompts`; `InsightPage`, `INSIGHT_PAGES`; `GET /api/insights?page=<tab>&unusedDays=<n>`; `Settings.recommendations` (`unusedDays`, `dismissed`).

### Changed

- The Insights page uses the same cards as the tabs (with Hide and the prompts where a rule has them). Its "worth a look" accent is violet instead of orange, which stays reserved for "waiting for you".
- The "plugin unused in this period" and "plugin hook adds tokens to every session" insights became the recommendations above (whole history, one card per issue). The "MCP servers connected but never called" insight became the unused-servers recommendation (whole history), and oversized MCP results are grouped per server instead of per tool.
- A wrapped line of a skill description now counts toward the skill it belongs to, not toward your own skills.
- The "auto-compactions" and "low cache days" insights became Sessions recommendations (one card per issue; the low-cache card names its likely causes and no longer claims a saving of its own, which the cache-rebuild card measures). The "agents waited for you" and startup-total cards are no longer tagged for the Overview, which now picks the best cards of every tab instead.
- The "oversized results" cards of built-in tools became one "huge outputs" recommendation, and "repeated reads" counts re-reads within one context (a session or a subagent), not across subagents of a session.

## 0.3.0

### Added

- **What did this agent change?** Click a planet (or the star) and its panel gets two tabs. **Changes**: every file the agent edited or wrote (Edit, MultiEdit, Write, NotebookEdit), relative to the session's folder, with +added / −removed lines counted from the calls themselves, the number of edits, "new" / "rewritten" for whole-file writes and when it was last touched, newest first, with a totals row; click a file for an inline mini-diff (red / green, the newest 8 changes, 40 lines each). Calls whose result was an error (denied, nothing to replace, …) are not counted: the file shows "1 failed", and a file where every attempt failed is listed dimmed at the end. Files the agent only read are one click away. **Steps**: the agent's recent tool calls (tool + short argument), short texts and spawns, newest first, each with done / error / running and a relative time, 50 at a time; it follows a working agent through the galaxy's existing poll. The Session page gets a **Files changed** block for the whole session (all agents, with their branch colors). Demo mode has believable changes and a live step feed. API (additive): `GET /api/session/:id/agent/:agentId/changes` → `AgentChanges` (`agentId` = a subagent id, `main` or `all`), with `FileChange`, `DiffHunk`, `FileRead`, `AgentStep`. Transcripts are parsed incrementally (a cached parser resumes from the last byte offset), large tool results are byte-scanned rather than parsed, and previews are capped while parsing.
- **Share a run: export a replay to a video or GIF.** "Export video" in the time machine's header renders the replay on your computer, frame by frame and faster than real time, into an **MP4** (H.264 via WebCodecs, muxed by `mp4-muxer`), a **WebM** (VP9, or VP8, via WebCodecs + `webm-muxer`) or a **GIF** (`gifenc`, at most 720 px wide, 15 fps, with a size estimate). Nothing is uploaded. Aspects: 16:9 (1920×1080 or 1280×720), 1:1 (1080×1080) and 9:16 (1080×1920 for Reels, Stories and Threads); the camera fits the system into each frame with safe margins (vertical clips keep clear of the apps' top and bottom chrome). Range: the whole session or a selection (I / O keys or "start / end at playhead" in the dialog; the selection shows as a band on the timeline). Length: 15, 30 or 60 s, or real speed with idle gaps squeezed (at most 10 min, GIF 60 s): idle gaps are compressed first, then busy stretches get more of the clip than quiet ones, with a smooth, bounded change of speed; a run shorter than the clip is never slowed down. Drawn into the frames, each optional: a title card (project, session title, date, model), an end card ("Made with Clorbit · github.com/MaxKarasha/clorbit" and the run's totals), a corner clock (original time and elapsed), live counters (agents, tool calls, tokens) and caption toasts for spawns, returns and waits. Overlays follow the UI language (English or Ukrainian). **Anonymize** (on by default for real data, not shown in demo mode): the project becomes "project", the session title, prompts, agent tasks and texts are dropped, tool labels are cut to the tool's name (no paths, commands, patterns, URLs or file names), agent types are kept only when they are plain identifiers. A progress bar with a live preview of the frame being rendered and cancel; the result has a preview player, a download (`clorbit-<project|session>-<date>.mp4`) and, where the browser allows GIFs on the clipboard, "Copy GIF". MP4 is hidden, with an explanation, where the browser cannot encode H.264; GIF always works. The same session and settings give identical frames (a manual clock, seeded randomness, no wall clock in rendering). The encoders load only when the dialog opens.
- **Subscription plan badge.** The status bar, the Overview's limits panel and Settings → Connection show your Claude plan as a small glowing pill (e.g. «Ultra · 20×», with the subscription date in Settings and the tooltip). It is read from `~/.claude.json` — only the plan fields of `oauthAccount` (`planDisplayName`, `organizationType`, the rate-limit tiers, `subscriptionCreatedAt`), cached by mtime; the rest of the file is never stored, logged or returned. `CLORBIT_CLAUDE_JSON` points at the file. API (additive): `Plan`, `LiveSnapshot.plan`, `AboutInfo.plan`. Demo mode shows «Max · 20×».
- **Limit bars.** The two subscription rings in the status bar became compact gauge bars («5 h» / «7 d»): the fill is the used % on a calm → amber → red ramp, a hatched stretch and a marker show the projected % at the reset, with the percentage and the forecast line ("runs out at 14:20" / "resets Fri 05:57") under each. Without a source the bars are dashed ghosts with a "connect" link.
- **Plans without a 5-hour window (Ultra).** When the status line reports the 7-day window but no 5-hour one, the 5 h bar shows **∞** ("no 5-hour limit"), there is no 5 h forecast or notification, and Overview → Subscription limits hides the 5 h series and says why. Before the first reading a small plan table (`shared/plan.ts`) fills in (tooltip "Ultra has no 5-hour window (from your plan)"); status-line data always wins, and a 5-hour window that reappears is picked up automatically. API (additive): `Limits.fiveHourWindow` (`'present' | 'none' | 'unknown'`), `WindowForecast.noWindow`.
- **`/clorbit statusline`** (CLI: `clorbit statusline`). Connects the subscription-limits capture without a clone of the repository: a dry run by default that prints exactly what changes; `--apply` backs up `settings.json` (timestamped) and rewrites only `statusLine.command`; running it again is a no-op; `--remove` restores the original command; with no status line, `--apply --create` adds a minimal one that prints the model and both limits. Settings → Connection and the Overview now recommend it first and the repository script second. The logic lives in `plugin/app/statusline.mjs`, shared with `scripts/install-hooks.mjs`.

- **Time machine: replay a session in the galaxy.** `#/replay/<session>` (a "▶ Replay" button in the session panel, the cluster list, every row of Sessions and the Session page header) shows only that session's system, driven by a replay clock: agents are born as comets, orbit, flash on tool calls and spiral back into their parent while the belt grows, the context ring fills and the star grows with the tokens spent; the event console shows the replayed events with their original timestamps, and the side panels describe the session as it was at the playhead. A glass timeline at the bottom has play/pause, speeds 1×–60× and **auto** (idle gaps over 30 s are squeezed to a few seconds and the replay fits into a couple of minutes), the original time and elapsed time, activity density, markers for spawns (violet), waits (orange), compactions and prompts (white); drag to seek, space to play/pause, ←/→ to step through events, Shift+←/→ to jump between markers. Live sessions replay up to the moment they were opened, with an optional "follow live". "Exit replay" goes back to the live galaxy. Works in demo mode (a believable 25–40 minute run with nested agents), in English and Ukrainian, and with reduce motion (no trails, instant births and returns).
- `GET /api/session/:id/replay` → `SessionReplay` (additive): session meta and a time-ordered list of replay events (spawns with parent, type and task; returns with tokens; tool calls; short texts; prompts; compactions; status changes; per-turn tokens with the main context). Waits come from the permission decisions Claude Code records (the user decided), questions to the user (`AskUserQuestion`, `ExitPlanMode`) and, for older transcripts, the 10-second heuristic. At most 20,000 events: spawns, returns, prompts, waits and compactions are always kept, tool calls and texts are sampled evenly and token turns merged (totals stay exact). Archived sessions replay their structure (agents, lifetimes, hourly tokens) from stored summaries.
- **Activity gravity in the galaxy.** Projects with a working or waiting session slowly drift into the centre (an eased 15–30 s move, never a jump); waiting ones get the spot closest to the centre. When a session stops being active it stays where it is; idle projects move aside, outward, only when an active one needs their space. Targets are deterministic and do not change between polls with the same data. Settings → Interface → "Gravity: pull active sessions to the centre" (on by default); off restores the fixed layout by project name. With reduce motion on, moves happen at once.
- **Pinning.** Drag a star or a cluster to put it somewhere else (pressing on empty space still pans); it stays there, marked with a pin next to its label, ignores gravity and the others make room for it. Double-click, right-click or Alt-click it — or "Unpin" in its side panel — to let it go. Pins are saved on the server (`Settings.layout.pins`, keyed `star:<project>:<sessionId>` / `cluster:<project>`, positions as fractions of the galaxy so they survive a different screen; at most 64; pins of sessions that are gone are dropped). "Reset layout" in Settings → Interface and in the zoom controls unpins everything and lets the galaxy rearrange itself. In demo mode pins live in memory only.
- **Subscription limit forecast.** With the status-line capture connected, Clorbit estimates how fast each window (5 h, 7 d) burns: a recency-weighted regression over the current window's limit history (resets split windows), or — while the history is thin — your transcript token rate calibrated against the % gained in the window. The status-bar rings became fuel gauges: a faint arc and a thin tick show the projected % at the reset, and a line under each ring says "runs out at 14:20" (amber; red when it is close or used up) or "lasts until reset"; the tooltip has the rate, reset time, confidence and basis. `GET /api/limits/forecast` returns it (`LimitsForecast`), and `LiveSnapshot.limitsForecast` carries it for the HUD; `/api/limits/history` points now include the reset times (all additive).
- **Overview → Subscription limits.** A chart of the 5 h and 7 d used % over the selected period, with reset markers and the dashed forecast to the next reset; without data it explains how to connect the source.
- **"Limit runs out early" notification** (`limit_forecast`): once per 5 h window, when the forecast says it runs out more than 20 minutes before its reset with at least medium confidence. Defaults: sound + in-app card.
- **How to connect the limits source** now lives in Settings → Connection: what the capture is, the exact command with a copy button, and the fact that it edits `~/.claude/settings.json` (with a backup) only when you run it — Clorbit never does it itself. The status bar's "how to connect" link opens it.
- Demo mode has a believable limits history and forecast.
- **Edge indicators.** While you are zoomed in elsewhere, a waiting (orange) or working (blue) project out of view gets a chip at the edge of the screen pointing at it — project, status and count. Chips stack without overlapping, stay clear of the status bar, breadcrumbs, side panel, console, ticker, zoom controls and toasts, and disappear once the project is on screen. Click one to fly there.

### Changed

- The `7 days` label in English is now `7 d`, to match the bars.
- Stars and planets are never orange any more: project and branch hues skip the orange band, which stays reserved for "waiting for you".

### Fixed

- The transparent part of the zoom-controls column no longer swallows clicks on the galaxy behind it.

## 0.2.2

### Fixed

- The "hooks not installed" pill no longer covers the side panel; it now sits in the breadcrumb row, which has its own backdrop and never runs under panels.
- Galaxy labels avoid the HUD (status bar, breadcrumbs, demo strip, event ticker, zoom controls) instead of drawing underneath it.
- In-app cards stay visible while the settings panel is open.

### Docs

- New README media: a smoother hero GIF (plus a sharper WebP), a gallery of eight screenshots, a bright social-preview image, and a link to the one-minute promo video.

## 0.2.1

### Fixed

- **The galaxy no longer turns into a ring of overlapping stars** when a project has many sessions in a day (typically automated `claude -p` runs from scripts or CI). Each run used to be its own star on a tiny fixed circle, so a hundred runs drew a solid ring of glowing stars and identical labels.

### Added

- **Automated sessions are recognized** from Claude Code's own fields: `entrypoint` (`sdk-cli` for `claude -p`, `sdk-ts` / `sdk-py` for the Agent SDK, the GitHub Action, `mcp`), the process `kind` (`daemon`, `daemon-worker`) and the first prompt's origin (`sdk`, `scheduled`). Additive API fields: `LiveSession.kind` (`'interactive' | 'automated'`), `LiveSession.entrypoint`, `EventContext.automated`. Summaries from 0.2.0 are classified from the head of their transcript, without a rescan.
- **Star clusters:** a project's sessions without a live process — and its automated runs, even while running — fold into one cluster body (a few small stars in a soft nebula, sized by tokens, labelled `product · 137 sessions in 24 h`; a dashed ring when it is mostly automated). Clicking it opens a side panel with the sessions (title, time, tokens, kind, status): each row opens the session, live ones can be shown as a star; plus "All sessions of <project>".
- **Settings → Interface → "Show automated sessions as separate stars"** (`interface.showAutomated`, off by default). While off, automated runs stay in the cluster, their console events are grouped into one collapsible row per project (`product (automated) · 42 events`) and they never trigger notifications.
- Demo mode has an automated-heavy project, `nightly-ci`, with 60 runs over the day and two running now.

### Changed

- **Layout that scales:** a project's stars sit on a ring that grows with their number and size, project groups push each other apart instead of overlapping, and only a project's main star is labelled until you zoom in or hover (its siblings then show their session titles). Labels avoid each other and the bodies, and fade instead of popping.
- **A cap of ~24 bodies on screen:** beyond it, the quietest projects fold their idle stars into their clusters (automated runs first); working and waiting sessions always stay visible.

## 0.2.0

### Added

- **Settings panel** behind a round profile button at the right end of the galaxy HUD and the analytics navigation: a glass slide-over (Esc / click outside closes it, focus stays inside). Settings are saved by the server in SQLite (schema v2: `settings` table) through `GET/PUT /api/settings`, validated and clamped.
- **Notifications** for seven events — waiting for you, answer ready, subagent finished / started, compaction, context almost full (> 85%), subscription limit (> 80%) — on four channels: sound, browser notification (with an "only when the tab is hidden" option), in-app cards and **system notifications** shown by the server itself (macOS `osascript`, Linux `notify-send`), which work with the tab closed. One detector (`shared/notify.ts`) drives both the web and the server: baseline on load, once per wait, live sessions only, deduplicated across hooks and transcripts.
- **Sounds** synthesized with Web Audio in three themes (Orbit, Minimal, Retro), a distinct sound per event with previews, volume and a master switch.
- **Do not disturb** with optional quiet hours (may cross midnight), and "Mute 1 h" on every card.
- **In-app cards** (toasts): stacked bottom-right, colored by event, click to fly to the session; "waiting" cards stay until the session moves on.
- **Interface** settings: language, auto tour, and a new **Reduce motion** option (slow orbits, no twinkling, instant camera moves).
- **Connection** summary: server version, data folder, hooks and limits-source state, event-store counts (`GET /api/about`).
- **Event console**: the galaxy's event ticker now colors projects and agents like their stars and planets, uses a glyph per event kind and is clickable (fly to the session or the agent). It expands into a docked, resizable drawer with history, filters by project and kind, search, pause and "clear view", and pops out into its own window (`#/console`) that drives the galaxy in the main tab over `BroadcastChannel`.
- `GET /api/events/recent` (the last 500 console events, kept in memory) and project/agent names on live events (`EventContext`), so console history stays readable after agents are gone.
- Status reason codes in the live API (`statusCode` / `statusArg`, `code` / `arg` on status events), additive.
- The demo now and then finishes a turn or asks for permission, so notifications can be tried on invented data.

### Changed

- The auto-tour switch is stored in the settings (a tour enabled in 0.1.1 is carried over once).

### Fixed

- The galaxy's zoom buttons disappeared while a session or agent panel was open.

## 0.1.1

- Galaxy camera: drag to pan, scroll / pinch to zoom toward the cursor, on-screen zoom buttons and keyboard (`+`, `-`, `0` reset, `Esc` up a level).
- Auto tour is now opt-in ("Auto tour" toggle in the HUD), remembered per browser, with a clear explanation.

## [0.1.0] - 2026-11-17

First public release.

### Added

- **Galaxy:** a live canvas view of Claude Code sessions (stars), subagents (planets and moons) and finished agents (asteroid belts), with live tool-call flashes, drill-down to a session and to a single agent, a status bar with tokens, burn rate, subscription limits and cache hit rate, and an automatic tour.
- **Analytics:** overview, skills and plugins, MCP servers, tools, subagents, startup context, sessions, a per-session timeline and rule-based insights with concrete fixes.
- **Local persistence:** summaries in `~/.clorbit/clorbit.db` (SQLite via `node:sqlite`), incremental re-scans, and archived history for transcripts Claude Code has already deleted.
- **Claude Code plugin** `clorbit`, installable with `/plugin marketplace add MaxKarasha/clorbit` and `/plugin install clorbit@clorbit`:
  - `/clorbit [open|start|stop|status]` to open the dashboard and manage the local server;
  - silent, asynchronous server autostart on session start (`CLORBIT_AUTOSTART=0` turns it off);
  - asynchronous hooks that stream session and agent events for exact live status and wait times.
- **CLI** (`plugin/app/cli.mjs`): `open`, `start`, `stop`, `status`, `ensure`; detached server with pid file and log in `~/.clorbit`, health check before reporting success, and a clear message when the port is taken by another program.
- **Prebuilt plugin:** the web app and a single-file server bundle (Node built-ins only) ship in `plugin/app`, so the plugin needs no install step.
- English and Ukrainian UI.
- **Honest data source:** when the server is not running, the galaxy and analytics show a "server isn't running" screen with how to start it, a Retry button and automatic re-checks — never substitute numbers. A demo mode with invented data is available only on request ("Try the demo", or `?demo=1`; `?mock=1` is an alias) and is clearly labelled on every screen, with a "Show my data" button.

[0.1.0]: https://github.com/MaxKarasha/clorbit/releases/tag/v0.1.0
