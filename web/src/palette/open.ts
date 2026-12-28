// Whether the ⌘K palette is open, and its global shortcut. Tiny and always loaded; the palette itself is a lazy chunk.
import { useSyncExternalStore } from 'react';

let open = false;
let opener: HTMLElement | null = null;
const listeners = new Set<() => void>();

function set(v: boolean) {
  if (open === v) return;
  open = v;
  listeners.forEach((l) => l());
}

export function openPalette() {
  opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  set(true);
}

export function closePalette(refocus = true) {
  set(false);
  if (refocus && opener?.isConnected) opener.focus({ preventScroll: true });
  opener = null;
}

export function usePaletteOpen(): boolean {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => void listeners.delete(cb); }, () => open);
}

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
export const SHORTCUT = isMac ? '⌘K' : 'Ctrl K';

/** ⌘K / Ctrl+K anywhere; the physical key, so it works in any keyboard layout. Returns the cleanup. */
export function listenShortcut(): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (e.code !== 'KeyK' || !(isMac ? e.metaKey : e.ctrlKey) || e.altKey || e.shiftKey) return;
    e.preventDefault();
    if (open) closePalette(); else openPalette();
  };
  window.addEventListener('keydown', onKey, true);
  return () => window.removeEventListener('keydown', onKey, true);
}
