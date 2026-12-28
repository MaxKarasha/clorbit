// The shell command that continues a session: Claude Code looks a session up by the folder it was started in.

/** Quotes a path for sh/zsh/bash/fish; a plain one is left alone. */
export function shellQuote(s: string): string {
  return /^[\w@%+=:,./~-]+$/.test(s) && !s.startsWith('~') ? s : `'${s.replace(/'/g, `'\\''`)}'`;
}

export function resumeCommand(cwd: string | null | undefined, sessionId: string): string {
  const run = `claude --resume ${sessionId}`;
  return cwd ? `cd ${shellQuote(cwd)} && ${run}` : run;
}
