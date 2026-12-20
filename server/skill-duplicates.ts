// Skill names that a session's skill listing has more than once: your own skill next to a plugin's of the same
// name, or two plugins with one name. Read from the listing Claude Code wrote at the start of each session, so it
// is what was actually loaded, not what lies on disk. Feeds LiveSnapshot.skillDuplicates and, through it, the
// `skill_duplicate` notification.
import type { SkillDuplicate } from '../shared/api.ts';

/** A session's skill listing: keys are 'name' (your own) or 'plugin:name', as FileSummary.skillsByName has them. */
export interface SessionListing {
  sessionId: string;
  project: string;
  /** When the session started. */
  at: number;
  skillsByName?: Record<string, number>;
}

const nameOf = (key: string) => {
  const i = key.indexOf(':');
  return i < 0 ? key : key.slice(i + 1);
};

/** Names listed more than once within one session's listing, across the given sessions; the latest session wins. */
export function skillDuplicatesOf(sessions: SessionListing[]): SkillDuplicate[] {
  const out = new Map<string, SkillDuplicate>();
  for (const s of sessions) {
    const groups = new Map<string, string[]>();
    for (const k of Object.keys(s.skillsByName ?? {})) {
      const name = nameOf(k);
      groups.set(name, [...(groups.get(name) ?? []), k]);
    }
    for (const [name, keys] of groups) {
      if (keys.length < 2) continue;
      const cur = out.get(name);
      const copies = [...new Set([...(cur?.copies ?? []), ...keys])].sort();
      out.set(name, !cur || s.at >= cur.at ? { name, copies, sessionId: s.sessionId, project: s.project, at: s.at } : { ...cur, copies });
    }
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}
