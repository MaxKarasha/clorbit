// The queue of sessions that need you, from a live snapshot (pure).
import type { AgentNode, LiveSession } from '@shared/api';

export interface QueueItem {
  s: LiveSession;
  /** waiting: a dialog is on screen, the agent stands still; ready: it finished its turn, the next word is yours. */
  kind: 'waiting' | 'ready';
  /** What it asks for: the command waiting for permission, the question, else its last words. */
  ask: string | null;
  /** The call that waits is a subagent's. */
  agent: string | null;
}

/** An answer older than this is no longer a queue, just an open terminal. */
export const READY_MAX_MS = 24 * 3_600_000;

function waitingAgent(n: AgentNode): AgentNode | null {
  if (n.status === 'waiting' && n.currentTool) return n;
  for (const c of n.children) { const w = waitingAgent(c); if (w) return w; }
  return null;
}

/** `AskUserQuestion "Which database?"` → the question. */
const question = (label: string) => /^AskUserQuestion "([\s\S]*)"$/.exec(label)?.[1] ?? label;

export function queueOf(sessions: LiveSession[], now: number, includeAutomated: boolean): QueueItem[] {
  const waiting: QueueItem[] = [];
  const ready: QueueItem[] = [];
  for (const s of sessions) {
    if (!s.alive || (s.kind === 'automated' && !includeAutomated)) continue;
    if (s.status === 'waiting') {
      const w = waitingAgent(s.root);
      const idle = s.statusCode === 'waitingInput' && !w;
      waiting.push({ s, kind: 'waiting', ask: w ? question(w.currentTool!) : !idle && s.root.currentTool ? question(s.root.currentTool) : s.root.lastText, agent: w && w.depth > 0 ? w.type : null });
    } else if (s.status === 'idle' && s.statusCode === 'answerReady' && now - s.statusSince < READY_MAX_MS) {
      ready.push({ s, kind: 'ready', ask: s.root.lastText, agent: null });
    }
  }
  // Who has stood still the longest goes first; among finished ones, the cache that is about to expire.
  waiting.sort((a, b) => a.s.statusSince - b.s.statusSince);
  const expiry = (q: QueueItem) => (q.s.cache && q.s.cache.expiresAt > now ? q.s.cache.expiresAt : Infinity);
  ready.sort((a, b) => (expiry(a) === expiry(b) ? b.s.statusSince - a.s.statusSince : expiry(a) - expiry(b)));
  return [...waiting, ...ready];
}

/** How long without a click or a key in Clorbit counts as having been away. */
export const AWAY_MS = 30 * 60_000;

/** The moment the user was last here, when they come back after a real absence; null otherwise. */
export function awaySince(lastSeen: number | null, now: number): number | null {
  return lastSeen !== null && lastSeen <= now && now - lastSeen >= AWAY_MS ? lastSeen : null;
}
