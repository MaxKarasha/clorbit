// Home page: the galaxy of sessions and agents + HUD (status bar, panels, event ticker).
import { useEffect, useRef, useState } from 'react';
import type { AnalyticsOverview, ClorbitEvent, LiveSession, LiveSnapshot } from '@shared/api';
import { ProfileButton } from '../components/ProfileButton';
import { DemoStrip, ServerOffline } from '../components/ServerState';
import { t, useLang, withLang } from '../i18n';
import { enterDemo, isDemo } from '../lib/demo';
import { dayKey, href } from '../lib/router';
import { getSettings, onLayoutReset, resetLayout, updateSettings, useSetting } from '../lib/settings';
import { feed, focusSession, onFocusRequest, takePendingFocus, type FocusRequest } from '../notify/feed';
import { ConsoleDrawer, popOutConsole, Ticker } from '../console/Console';
import { consoleStore, loadRecent, setColorProvider, setColorSource, shareColors } from '../console/store';
import { GalaxyEngine, type Focus } from './engine';
import { MockFeed } from './mock';
import { ChangesSection } from './AgentChanges';
import { AgentPanel, ClusterPanel, findAgent, Legend, SessionPanel, type PinState } from './panels';
import { galaxyView, isCowork, type ClusterInfo } from './plan';
import { clusterPinKey, prunePins, starPinKey, withoutPin, withPin, type Pins } from './gravity';
import SearchButton from '../palette/SearchButton';
import { AgentCrumbs, usePanelFlag, useReduceMotion, ZoomPad } from './shared';
import StatusMetrics from './StatusMetrics';
import './galaxy.css';

export default function GalaxyPage() {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<GalaxyEngine | null>(null);
  const snapRef = useRef<LiveSnapshot | null>(null);
  const [snap, setSnap] = useState<LiveSnapshot | null>(null);
  const [focus, setFocus] = useState<Focus>({ t: 'none' });
  const [consoleOpen, setConsoleOpen] = useState(false);
  // Demo mode is fixed for the lifetime of this component: App remounts the galaxy when it changes.
  const [demo] = useState(isDemo);
  const [offline, setOffline] = useState(false);
  const [checking, setChecking] = useState(false);
  const retryRef = useRef<() => void>(() => {});
  const [legend, setLegend] = useState(false);
  // Auto tour is opt-in; it lives in the settings (the HUD button is a quick switch).
  const tour = useSetting((s) => s.interface.autoTour);
  const setTour = (v: boolean) => updateSettings({ interface: { autoTour: v } });
  const showAutomated = useSetting((s) => s.interface.showAutomated);
  const showCowork = useSetting((s) => s.interface.showCowork);
  const names = useSetting((s) => s.sessionNames);
  const gravity = useSetting((s) => s.layout.gravity);
  const pins = useSetting((s) => s.layout.pins);
  const lang = useLang();

  /** Focuses a session, or one of its live agents (a finished agent falls back to its session). */
  function focusOn(f: FocusRequest) {
    const eng = engineRef.current;
    const s = snapRef.current?.sessions.find((x) => x.sessionId === f.sessionId);
    if (!eng || !s || (isCowork(s) && !getSettings().interface.showCowork)) return;
    // A session folded into a cluster is taken out of it as a star first.
    eng.reveal(f.sessionId, f.agentId && f.agentId !== 'main' && findAgent(s.root, f.agentId) ? f.agentId : undefined);
  }

  useEffect(() => {
    const eng = new GalaxyEngine(canvasRef.current!, {
      onFocus: setFocus,
      onDistant: (p) => { location.hash = href('/analytics/sessions', { project: p, range: '30d' }); },
      hud: () => {
        const root = rootRef.current;
        if (!root) return [];
        const hard = [...root.querySelectorAll('.gx-status, .gx-crumbs, .gx-demo')].map((el) => ({ el }));
        const soft = [...root.querySelectorAll('.gx-ticker__bar, .gx-tick .cl-line, .gx-zoom-pad, .gx-zoom-hint')].map((el) => ({ el, soft: true }));
        return [...hard, ...soft];
      },
      // Edge chips stay inside what the HUD leaves free and step around the rest.
      edges: () => {
        const root = rootRef.current;
        if (!root) return { cuts: [], avoid: [] };
        const all = (sel: string) => [...root.querySelectorAll(sel)];
        return {
          cuts: [
            ...all('.gx-status, .gx-crumbs, .gx-demo, .gx-banner').map((el) => ({ el, side: 'top' as const })),
            ...all('.gx-panel').map((el) => ({ el, side: 'right' as const })),
            ...all('.gx-console').map((el) => ({ el, side: 'bottom' as const })),
          ],
          avoid: [...all('.gx-ticker__bar, .gx-tick, .gx-zoom-pad, .gx-zoom-hint, .gx-legend'), ...document.querySelectorAll('.toast')],
        };
      },
      // Pins are a setting (saved on the server; only in memory in demo mode).
      onPins: (p) => updateSettings({ layout: { pins: p } }),
    });
    engineRef.current = eng;
    // The console takes its colors from the scene (and shares them with console windows).
    consoleStore.reset();
    setColorProvider(eng.knownColor);
    setColorSource(eng.colorMap);
    if (import.meta.env.DEV) (window as unknown as { __galaxy?: GalaxyEngine }).__galaxy = eng;
    return () => { setColorProvider(null); setColorSource(null); eng.destroy(); };
  }, []);

  useEffect(() => { if (engineRef.current) engineRef.current.tourOn = tour; }, [tour]);
  useEffect(() => { engineRef.current?.setShowAutomated(showAutomated); }, [showAutomated]);
  useEffect(() => {
    const raw = snapRef.current;
    if (!raw) return;
    const eng = engineRef.current;
    // Hiding Cowork while one of its sessions is focused goes back to the whole galaxy.
    const f = eng?.getFocus();
    if (!showCowork && f && (f.t === 'sys' || f.t === 'agent') && raw.sessions.some((x) => x.sessionId === f.sessionId && isCowork(x))) eng!.setFocus({ t: 'none' }, true);
    eng?.sync(galaxyView(raw, showCowork, names));
  }, [showCowork, names]);
  useEffect(() => { engineRef.current?.setGravity(gravity); }, [gravity]);
  useEffect(() => { engineRef.current?.setPins(pins); }, [pins]);
  // The last body that was unpinned (panel button, double-, right- or Alt-click), so its panel can pin it back.
  const [unpinned, setUnpinned] = useState<{ key: string; at: Pins[string] } | null>(null);
  const prevPins = useRef(pins);
  useEffect(() => {
    const prev = prevPins.current;
    prevPins.current = pins;
    const gone = Object.keys(prev).filter((k) => !(k in pins));
    if (gone.length === 1) setUnpinned({ key: gone[0], at: prev[gone[0]] });
    else if (gone.length > 1) setUnpinned(null); // "Reset layout": nothing single to bring back
    else setUnpinned((u) => (u && u.key in pins ? null : u)); // pinned again (dragged or restored)
  }, [pins]);
  useEffect(() => onLayoutReset(() => engineRef.current?.resetLayout()), []);
  useReduceMotion(engineRef);

  // Toasts and browser notifications ask to focus a session.
  useEffect(() => onFocusRequest(focusOn), []);
  usePanelFlag(focus.t !== 'none');

  // Data: the real server or the demo feed.
  useEffect(() => {
    // The notification center listens to what this page receives (no second connection).
    const detach = feed.attachSource();
    const onSnap = (s: LiveSnapshot) => {
      snapRef.current = s; setSnap(s); engineRef.current?.sync(galaxyView(s, getSettings().interface.showCowork, getSettings().sessionNames));
      // Pins of sessions that are gone are dropped lazily (never while the history scan may still be incomplete).
      if (s.scan.done) {
        const pruned = prunePins(getSettings().layout.pins, s.sessions);
        if (pruned) updateSettings({ layout: { pins: pruned } });
      }
      feed.snapshot(s);
      shareColors();
      const pending = takePendingFocus();
      if (pending) focusOn(pending);
    };
    const onEvent = (e: ClorbitEvent) => {
      engineRef.current?.pushEvent(e);
      feed.event(e);
      consoleStore.add(e, snapRef.current);
    };
    if (demo) {
      const m = new MockFeed(onSnap, onEvent);
      return () => { m.stop(); detach(); };
    }
    let alive = true;
    let fails = 0;
    let down = false;
    let es: EventSource | null = null;
    const openEvents = () => {
      es?.close();
      es = new EventSource(withLang('/api/events', lang));
      es.onmessage = (m) => { try { onEvent(JSON.parse(m.data) as ClorbitEvent); } catch { /* skip service messages */ } };
    };
    const loadDistant = async () => {
      try {
        const d = (n: number) => dayKey(new Date(Date.now() - n * 86400e3));
        const r = await fetch(withLang(`/api/analytics/overview?from=${d(29)}&to=${d(0)}`, lang));
        if (!r.ok) return;
        const o = (await r.json()) as AnalyticsOverview;
        engineRef.current?.setDistant(o.projects.map((p) => ({ name: p.label, total: p.total, sessions: p.sessions })));
      } catch { /* distant stars are optional */ }
    };
    // No demo substitution: when the server is unreachable the page says so and keeps polling.
    const load = async () => {
      try {
        const r = await fetch(withLang('/api/live', lang));
        if (!r.ok) throw new Error(String(r.status));
        const s = (await r.json()) as LiveSnapshot;
        if (!alive) return;
        fails = 0;
        if (down) {
          // Back online, silently: an EventSource that got an error response does not reconnect by itself.
          down = false;
          if (!es || es.readyState === EventSource.CLOSED) openEvents();
          loadDistant();
        }
        setOffline(false);
        onSnap(s);
      } catch {
        // Before the first snapshot one failure is enough; afterwards ignore a single blip (e.g. a dev restart).
        if (alive && (++fails >= 2 || !snapRef.current)) {
          down = true;
          setOffline(true);
        }
      } finally {
        if (alive) setChecking(false);
      }
    };
    retryRef.current = () => { setChecking(true); load(); };
    load();
    loadDistant();
    openEvents();
    const iv2 = window.setInterval(loadDistant, 120000);
    const iv = window.setInterval(load, 3000);
    return () => { alive = false; clearInterval(iv); clearInterval(iv2); es?.close(); detach(); };
  }, [demo, lang]);

  const openConsole = () => {
    setConsoleOpen(true);
    if (!demo) void loadRecent();
  };
  const eng = engineRef.current;
  const view = snap ? galaxyView(snap, showCowork, names) : null;
  const fSession: LiveSession | undefined = focus.t === 'sys' || focus.t === 'agent'
    ? view?.sessions.find((s) => s.sessionId === focus.sessionId) : undefined;
  // Read on every render (snapshots re-render the page), so the list follows the cluster.
  const fCluster: ClusterInfo | null = focus.t === 'cluster' ? eng?.cluster(focus.project) ?? null : null;
  const fAgent = focus.t === 'agent' && fSession ? findAgent(fSession.root, focus.agentId) : null;
  const go = (f: Focus) => engineRef.current?.setFocus(f, true);
  /** The panel's ×: the same as clicking the focused body again (an agent goes up to its parent, the rest closes). */
  const close = () => engineRef.current?.up(true);
  /** The panel's pin row: "Pinned here · Unpin" for a pinned body, "Unpinned · Pin back" right after it was unpinned. */
  const pinOf = (key: string): PinState | null => {
    if (key in pins) return { pinned: true, act: () => updateSettings({ layout: { pins: withoutPin(getSettings().layout.pins, key) } }) };
    if (unpinned?.key === key) { const at = unpinned.at; return { pinned: false, act: () => updateSettings({ layout: { pins: withPin(getSettings().layout.pins, key, at) } }) }; }
    return null;
  };

  // Numbers are shown only while they are current: never stale ones under the offline screen.
  const shown = offline ? null : snap;

  return (
    <div ref={rootRef} className={`gx${demo ? ' gx--demo' : ''}`}>
      <canvas ref={canvasRef} className="gx-canvas" />
      <header className="gx-status">
        <div className="gx-brand"><span className="gx-logo" />Clorbit</div>
        <div className="gx-metrics">{shown && <StatusMetrics snap={shown} />}</div>
        <nav className="gx-nav">
          <a className="gx-btn" href={href('/analytics/overview')}>{t('gx.nav.analytics')}</a>
          <a className="gx-btn" href={href('/analytics/context')}>{t('gx.nav.context')}</a>
          <a className="gx-btn" href={href('/insights')}>{t('gx.nav.insights')}</a>
          <SearchButton />
          <ProfileButton
            className="prof--gx"
            galaxy={{
              tour: { on: tour, set: setTour },
              cowork: shown && (shown.cowork || shown.sessions.some(isCowork))
                ? { on: showCowork, set: (v) => updateSettings({ interface: { showCowork: v } }) }
                : undefined,
              legend: () => setLegend((l) => !l),
            }}
          />
        </nav>
      </header>
      {demo && <DemoStrip className="gx-demo" />}

      <div className="gx-crumbs">
        <button onClick={() => go({ t: 'none' })}>{t('gx.crumbs.fleet')}</button>
        {fSession && (<><span>▸</span><button onClick={() => go({ t: 'sys', sessionId: fSession.sessionId })}>{fSession.project}</button></>)}
        {fCluster && (<><span>▸</span><button onClick={() => go({ t: 'cluster', project: fCluster.project })}>{t('gx.crumbs.cluster', { project: fCluster.project })}</button></>)}
        {fSession && fAgent && <AgentCrumbs s={fSession} chain={fAgent.chain} eng={eng} go={go} />}
        {focus.t !== 'none' && <em>{t('gx.crumbs.hint')}</em>}
        {shown && !demo && !shown.hooksInstalled && <span className="gx-pill" title={t('gx.bar.noHooksTitle')}>{t('gx.bar.noHooks')}</span>}
      </div>

      {shown && !shown.scan.done && !demo && (
        <div className="gx-banner">{t('gx.scanning', { done: shown.scan.filesDone, total: shown.scan.filesTotal })}</div>
      )}
      {shown && shown.sessions.length === 0 && !demo && (
        <div className="gx-empty">
          <h2>{t('gx.empty.title')}</h2>
          <p>{t('gx.empty.text', { cmd: '`claude`' }).split('`').map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part))}</p>
          <button type="button" className="gx-btn" onClick={enterDemo}>{t('demo.try')}</button>
        </div>
      )}
      {offline && (
        <div className="gx-offline">
          <ServerOffline onRetry={() => retryRef.current()} checking={checking} />
        </div>
      )}

      {!offline && fSession && focus.t === 'sys' && (
        <SessionPanel
          s={fSession} eng={eng} onAgent={(id) => go({ t: 'agent', sessionId: fSession.sessionId, agentId: id })} pin={pinOf(starPinKey(fSession.project, fSession.sessionId))} onClose={close}
          changes={<ChangesSection sessionId={fSession.sessionId} agentId="main" rev={`${fSession.root.lastActivity}:${fSession.root.toolCalls}:${fSession.status}`} live={fSession.alive && fSession.status === 'working'} />}
        />
      )}
      {!offline && fCluster && <ClusterPanel c={fCluster} onReveal={(id) => engineRef.current?.reveal(id)} pin={pinOf(clusterPinKey(fCluster.project))} onClose={close} />}
      {!offline && fSession && fAgent && (
        <AgentPanel
          s={fSession} a={fAgent.node} parent={fAgent.chain[fAgent.chain.length - 2] ?? null} eng={eng} onAgent={(id) => go({ t: 'agent', sessionId: fSession.sessionId, agentId: id })} onClose={close}
          changes={<ChangesSection sessionId={fSession.sessionId} agentId={fAgent.node.id} rev={`${fAgent.node.lastActivity}:${fAgent.node.toolCalls}:${fAgent.node.status}`} live={fSession.alive && (fAgent.node.status === 'working' || fAgent.node.status === 'waiting')} />}
        />
      )}

      {!offline && (
        <div className={`gx-zoom${focus.t !== 'none' ? ' gx-zoom--panel' : ''}`}>
          <ZoomPad engine={engineRef}>
            <button className="gx-zoom-layout" onClick={resetLayout} title={t('gx.zoom.layout')} aria-label={t('gx.zoom.layout')}>
              <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                <circle cx="12" cy="12" r="2.4" fill="currentColor" stroke="none" />
                <circle cx="12" cy="12" r="7.5" strokeOpacity=".45" strokeDasharray="2 3" />
                <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" />
              </svg>
            </button>
          </ZoomPad>
          <div className="gx-zoom-hint">{t('gx.zoom.hint')}</div>
        </div>
      )}

      {consoleOpen ? (
        <ConsoleDrawer onFocus={(sid, aid) => focusSession(sid, aid)} onClose={() => setConsoleOpen(false)} onPopOut={popOutConsole} />
      ) : (
        <Ticker onFocus={(sid, aid) => focusSession(sid, aid)} onExpand={openConsole} onPopOut={popOutConsole} />
      )}

      {legend && <Legend onClose={() => setLegend(false)} />}
    </div>
  );
}
