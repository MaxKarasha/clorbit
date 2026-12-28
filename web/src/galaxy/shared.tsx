// What the live galaxy and the time machine have in common around the canvas.
import { useEffect, type ReactNode, type RefObject } from 'react';
import type { AgentNode, LiveSession } from '@shared/api';
import { t } from '../i18n';
import { useSetting } from '../lib/settings';
import type { Focus, GalaxyEngine } from './engine';

type EngineRef = RefObject<GalaxyEngine | null>;

/** The engine follows "Reduce motion" from the settings and from the system. Call it after the effect that creates the engine. */
export function useReduceMotion(engine: EngineRef) {
  const on = useSetting((s) => s.interface.reduceMotion);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => { if (engine.current) engine.current.reduceMotion = on || mq.matches; };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [engine, on]);
}

/** Toasts sit above the zoom controls and move left when a side panel is open (styles/settings.css). */
export function usePanelFlag(open: boolean) {
  useEffect(() => { document.documentElement.dataset.gx = open ? 'panel' : 'on'; }, [open]);
  useEffect(() => () => { delete document.documentElement.dataset.gx; }, []);
}

/** Zoom in, zoom out, reset; `children` adds buttons of the page's own. */
export function ZoomPad({ engine, children }: { engine: EngineRef; children?: ReactNode }) {
  return (
    <div className="gx-zoom-pad">
      <button onClick={() => engine.current?.zoomBy(1.3)} title={t('gx.zoom.in')} aria-label={t('gx.zoom.in')}>+</button>
      <button onClick={() => engine.current?.zoomBy(1 / 1.3)} title={t('gx.zoom.out')} aria-label={t('gx.zoom.out')}>−</button>
      <button onClick={() => engine.current?.resetView()} title={t('gx.zoom.reset')} aria-label={t('gx.zoom.reset')}>⟲</button>
      {children}
    </div>
  );
}

/** Breadcrumbs from the session's first subagent down to the focused one (`chain` starts at the main agent). */
export function AgentCrumbs({ s, chain, eng, go }: { s: LiveSession; chain: AgentNode[]; eng: GalaxyEngine | null; go: (f: Focus) => void }) {
  return chain.slice(1).map((n) => (
    <span key={n.id} className="gx-crumb-agent">
      <span>▸</span>
      <button onClick={() => go({ t: 'agent', sessionId: s.sessionId, agentId: n.id })} style={{ color: eng?.colorOf(s.sessionId, n.id) }}>{n.type}</button>
    </span>
  ));
}
