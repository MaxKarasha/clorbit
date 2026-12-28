// State of the queue panel: the last snapshot (whoever fetched it), open or not, and the last absence.
import { useSyncExternalStore } from 'react';
import type { LiveSnapshot, SinceReport } from '@shared/api';
import { apiGet } from '../lib/api';
import { isDemo } from '../lib/demo';
import { awaySince } from './model';

interface State { snap: LiveSnapshot | null; open: boolean; since: SinceReport | null; fresh: boolean }

let state: State = { snap: null, open: false, since: null, fresh: false };
const listeners = new Set<() => void>();
const set = (p: Partial<State>) => { state = { ...state, ...p }; listeners.forEach((l) => l()); };

export const useInbox = <T,>(pick: (s: State) => T): T =>
  useSyncExternalStore((cb) => { listeners.add(cb); return () => void listeners.delete(cb); }, () => pick(state));

export const inboxSnapshot = (snap: LiveSnapshot) => set({ snap });
export const openInbox = () => set({ open: true, fresh: false });
export const closeInbox = () => set({ open: false });
export const toggleInbox = () => (state.open ? closeInbox() : openInbox());
export const dismissFresh = () => set({ fresh: false });
export const resetInbox = () => set({ snap: null, since: null, fresh: false, open: false });

const KEY = 'clorbit.seen';
const read = (): number | null => { try { return Number(localStorage.getItem(KEY)) || null; } catch { return null; } };
const write = (ts: number) => { try { localStorage.setItem(KEY, String(ts)); } catch { /* storage unavailable */ } };

async function loadSince(ts: number) {
  try {
    const { data } = await apiGet<SinceReport>(`/api/since?ts=${ts}`);
    if (data.sessionsTotal || data.automated.sessions) set({ since: data, fresh: !state.open });
  } catch { /* an older or stopped server: no summary */ }
}

/** Notices when the user comes back: the first click, key or visit after an absence. Returns the cleanup. */
export function watchPresence(): () => void {
  if (isDemo()) { void loadSince(Date.now() - 3 * 3_600_000).then(dismissFresh); return () => {}; }
  let wrote = 0;
  const here = () => {
    const now = Date.now();
    if (now - wrote < 15_000) return;
    wrote = now;
    const since = awaySince(read(), now);
    write(now);
    if (since) void loadSince(since);
  };
  const onVisible = () => { if (!document.hidden) here(); };
  onVisible();
  const opts = { capture: true, passive: true } as const;
  window.addEventListener('pointerdown', here, opts);
  window.addEventListener('keydown', here, opts);
  document.addEventListener('visibilitychange', onVisible);
  return () => {
    window.removeEventListener('pointerdown', here, opts);
    window.removeEventListener('keydown', here, opts);
    document.removeEventListener('visibilitychange', onVisible);
  };
}
