# Security policy

## Model

Clorbit is a local tool that only shows. It does nothing on its own: each action (open a terminal, open a file, stop a process) runs only when the user presses its button in the UI, and stopping a process asks for confirmation first.


- The server listens on **127.0.0.1 only** and has no authentication. Anyone with access to your user account (or any process on your machine) can read the dashboard; nothing on your network can.
- It **reads** Claude Code's data in `~/.claude` (transcripts, session pid files, settings) and **never writes** there at runtime. The optional status-line capture (`/clorbit statusline`, `clorbit statusline` or `scripts/install-hooks.mjs`) writes to `~/.claude/settings.json` only when you run it with `--apply`, after a dry run and with a timestamped backup. From `~/.claude.json` (read-only) Clorbit keeps only the subscription plan fields of `oauthAccount`; the rest of the file (email, ids, organization, project history) is dropped right after parsing and never stored, logged or returned.
- It stores its own data in `~/.clorbit` (SQLite database and an optional status-line capture). Transcript summaries can contain session titles, short tool labels (for example the first 40 characters of a Bash command), the latest assistant text and file paths. Treat `~/.clorbit` with the same care as `~/.claude`.
- The hooks plugin sends hook payloads to `http://127.0.0.1:4980/api/hook` (or `CLORBIT_URL` / `CLORBIT_PORT`). Only a few fields are stored (call id, command / path / URL up to 200 characters, folder, notification text); tool events are kept for 14 days by default, the rest for 90.
- The plugin's SessionStart hook may start the Clorbit server (`node plugin/app/cli.mjs ensure`) as a detached process of your user, bound to `127.0.0.1` only. `CLORBIT_AUTOSTART=0` disables it. The `/clorbit` command can only run that CLI (its `allowed-tools` is limited to it).
- "Open in terminal" (`POST /api/session/<id>/terminal`) accepts JSON from a local page only. For a live Claude Code session it reads a fixed list of environment variables of that process (`ps -E` / `/proc/<pid>/environ`), its tty and its parent `.app`, validates each value against a strict pattern (a `warp://session/<id>` link, digits for pane and window ids, a path for sockets, a bundle id) and runs `open`, `osascript`, `tmux`, `wezterm` or `kitten` with an argument list, never through a shell. It only selects tabs and brings apps to the front; it never sends input to a terminal.
- "Stop" on the Processes page (`POST /api/procs/stop`, sent only after the user confirmed it) accepts JSON from a local page only. The server lists processes with `ps` and `lsof` (or `/proc` on Linux) through argument lists, re-scans before stopping, and stops only a group from that list — the Bash tool's processes under a Claude Code session, or orphans whose folder is a known project — whose root still has the same pid **and** start time, and signals only the pids the confirmation dialog showed. It never signals `claude` or a tree that contains it, terminal multiplexers, Clorbit itself or its ancestors, and only processes of the same user. SIGTERM goes to children first; SIGKILL after 3 s only to survivors whose pid and start time are unchanged; each stop is written to the server log. `~/.clorbit/procs-seen.json` remembers which session started which process (pid, start time, session id, title, project).
- There is no telemetry. The only external request is the Google Fonts stylesheet loaded by the web page.

Please do not expose the server to other machines (reverse proxies, port forwarding, `0.0.0.0` bindings): it would expose your Claude Code activity.

## Supported versions

Only the latest release on the `main` branch receives security fixes.

## Reporting a vulnerability

Please **do not open a public issue** for security problems. Instead, report privately via GitHub's [private vulnerability reporting](https://github.com/MaxKarasha/clorbit/security/advisories/new) for this repository.

Include what you found, how to reproduce it, and the impact you expect. You should get an acknowledgement within a week. Once a fix is released, you are welcome to be credited in the release notes.

Examples of what we care about: the server becoming reachable from outside localhost, writes to `~/.claude`, path traversal in static file serving, injection through transcript or hook content rendered in the UI, or leakage of data outside `~/.clorbit`.
