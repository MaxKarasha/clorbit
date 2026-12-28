// Side panels of the galaxy (session, agent, cluster) and the legend; the session and agent ones also serve the time machine.
import { useEffect, useState, type ReactNode } from 'react';
import type { AgentNode, LiveSession } from '@shared/api';
import RenameTitle from '../components/RenameTitle';
import TerminalButton from '../components/TerminalButton';
import { projectColor } from '../console/store';
import { t, tp, type MsgKey } from '../i18n';
import { href } from '../lib/router';
import { prettyModel, short, type GalaxyEngine } from './engine';
import { fmtAgo, fmtDur, fmtTok, tSum } from './format';
import { isCowork, type ClusterInfo } from './plan';

const statusWord = (s: string) => (['working', 'waiting', 'idle', 'stopped', 'done'].includes(s) ? t(`gx.status.${s}` as MsgKey) : '');

export function findAgent(root: AgentNode, id: string): { node: AgentNode; chain: AgentNode[] } | null {
  if (root.id === id) return { node: root, chain: [root] };
  for (const c of root.children) {
    const r = findAgent(c, id);
    if (r) return { node: r.node, chain: [root, ...r.chain] };
  }
  return null;
}

function quote(t: string, n: number) {
  const s = short(t.trim(), n);
  return /^[«"“]/.test(s) ? s : `«${s}»`;
}

function TokBars({ t: tk }: { t: { input: number; output: number; cacheRead: number; cacheWrite: number } }) {
  const total = Math.max(1, tSum(tk));
  const parts: [string, number, string][] = [[t('gx.tok.cacheRead'), tk.cacheRead, '#6E8BFF'], [t('gx.tok.cacheWrite'), tk.cacheWrite, '#B58CFF'], [t('gx.tok.input'), tk.input, '#5CC8FF'], [t('gx.tok.output'), tk.output, '#7FE0C4']];
  return (
    <div className="gx-tokbars">
      <div className="gx-stack">{parts.map(([k, v, c]) => <i key={k} style={{ width: `${(v / total) * 100}%`, background: c }} />)}</div>
      <div className="gx-legend-row">{parts.map(([k, v, c]) => <span key={k}><i style={{ background: c }} />{k} {fmtTok(v)}</span>)}</div>
    </div>
  );
}

function Tree({ s, node, eng, onAgent, depth = 0 }: { s: LiveSession; node: AgentNode; eng: GalaxyEngine | null; onAgent: (id: string) => void; depth?: number }) {
  return (
    <>
      <button className="gx-tree-row" style={{ paddingLeft: 10 + depth * 16 }} onClick={() => node.depth && onAgent(node.id)} disabled={!node.depth}>
        <i className="dot" style={{ background: eng?.colorOf(s.sessionId, node.id), boxShadow: `0 0 8px ${eng?.colorOf(s.sessionId, node.id)}` }} />
        <b>{node.depth ? node.type : t('gx.manager')}</b>
        <span>{short(node.currentTool ?? statusWord(node.status), 34)}</span>
        <em>{fmtTok(tSum(node.tokens))}</em>
      </button>
      {node.children.map((c) => <Tree key={c.id} s={s} node={c} eng={eng} onAgent={onAgent} depth={depth + 1} />)}
    </>
  );
}

/** The panel's close button (top right, stays visible while the panel scrolls). */
function PanelClose({ onClose }: { onClose: () => void }) {
  return (
    <button type="button" className="gx-close" onClick={onClose} title={t('gx.panel.closeTitle')} aria-label={t('gx.panel.close')}>
      <svg viewBox="0 0 16 16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7" /></svg>
    </button>
  );
}

/** A pinned body (act unpins it) or one just unpinned (act pins it back where it was). */
export type PinState = { pinned: boolean; act: () => void };

/** Re-renders every `ms` so countdowns move between snapshots. */
function useClock(ms: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return now;
}

const hhmm = (ts: number) => new Date(ts).toTimeString().slice(0, 5);

/** The prompt cache of a session that is not working: how long it lasts, or what its expiry will cost. */
function CacheLine({ s }: { s: LiveSession }) {
  const now = useClock(15_000);
  const c = s.cache;
  if (!c || !s.alive || s.status === 'working' || s.limitHit) return null;
  const tok = fmtTok(c.tokens ?? 0);
  const left = c.expiresAt - now;
  const note = c.estimated ? t('gx.cache.estimated') : '';
  if (left <= 0) return <div className="gx-cache gx-cache--expired">{t('gx.cache.expired', { ago: fmtAgo(c.expiresAt, now), tok })}{note}</div>;
  const frac = Math.min(1, left / c.ttlMs);
  return (
    <div className={`gx-cache${left < 10 * 60_000 ? ' gx-cache--soon' : ''}`} title={t('gx.cache.leftTitle', { time: hhmm(c.expiresAt), tok }) + note}>
      <span>{t('gx.cache.left', { left: fmtDur(left) })}</span>
      <i className="gx-cache__bar"><i style={{ width: `${frac * 100}%` }} /></i>
    </div>
  );
}

/** A request refused by a subscription limit: which window and when it resets. */
function LimitLine({ s }: { s: LiveSession }) {
  const now = useClock(30_000);
  const h = s.limitHit!;
  const text = h.resetsAt && h.window
    ? t('gx.limit.reset', { w: t(h.window === '7d' ? 'gx.limit.w7d' : 'gx.limit.w5h'), time: hhmm(h.resetsAt), left: fmtDur(Math.max(0, h.resetsAt - now)) })
    : t('gx.limit.text', { text: h.text });
  return <div className="gx-reason gx-reason--limit" title={h.text}>{text}</div>;
}

/** "Pinned here · Unpin" under a pinned body's panel header; "Unpinned · Pin back" right after an unpin. */
function PinRow({ pin }: { pin: PinState }) {
  return (
    <div className={`gx-pinrow${pin.pinned ? '' : ' gx-pinrow--off'}`}>
      <span><i aria-hidden className="gx-pinrow__glyph" />{t(pin.pinned ? 'gx.panel.pinned' : 'gx.panel.unpinned')}</span>
      <button type="button" className="gx-btn" onClick={pin.act} title={t(pin.pinned ? 'gx.panel.unpinTitle' : 'gx.panel.repinTitle')}>{t(pin.pinned ? 'gx.panel.unpin' : 'gx.panel.repin')}</button>
    </div>
  );
}

/** `now`: the clock the panel measures against (a replay's current moment); `replay`: inside the time machine;
 *  `changes`: the live "Changes / Steps" section (not in replays). */
export function SessionPanel({ s, eng, onAgent, pin, onClose, now, replay = false, changes }: { s: LiveSession; eng: GalaxyEngine | null; onAgent: (id: string) => void; pin: PinState | null; onClose?: () => void; now?: number; replay?: boolean; changes?: ReactNode }) {
  const at = now ?? Date.now();
  const ctx = s.contextTokens && s.contextLimit ? s.contextTokens / s.contextLimit : null;
  const col = eng?.colorOf(s.sessionId, 'main');
  return (
    <aside className="gx-panel" style={{ ['--acc' as string]: col }}>
      {onClose && <PanelClose onClose={onClose} />}
      <div className="gx-panel-head">
        <span className={`gx-status-chip ${s.status}`}>{statusWord(s.status)}</span>
        <h3>{s.project}</h3>
        <p>{replay ? (s.title ?? s.name ?? s.sessionId.slice(0, 8)) : <RenameTitle sessionId={s.sessionId} title={s.title} autoTitle={s.autoTitle} fallback={s.name ?? s.sessionId.slice(0, 8)} variant="gx" />}</p>
        <div className="gx-meta">{prettyModel(s.model)}{s.effort && <> · {t('gx.panel.effort')} <b>{s.effort}</b></>}{s.gitBranch && <> · {s.gitBranch}</>}{s.kind === 'automated' && <> · <span className="gx-kind">{t('gx.panel.automatedRun')}</span></>}{isCowork(s) && <> · <span className="gx-kind" title={t('gx.panel.coworkTitle')}>Cowork</span></>}</div>
      </div>
      {pin && <PinRow pin={pin} />}
      {!replay && s.limitHit ? <LimitLine s={s} /> : s.statusReason && <div className={`gx-reason ${s.status}`}>{s.statusReason}</div>}
      {!replay && <CacheLine s={s} />}
      {!replay && s.alive && !isCowork(s) && <TerminalButton sessionId={s.sessionId} info={s.terminal} className={s.status === 'waiting' ? 'gx-btn primary' : 'gx-btn'} />}
      {s.root.lastText && <blockquote className="gx-quote">{quote(s.root.lastText, 220)}</blockquote>}
      <div className="gx-grid">
        <div><label>{t('gx.panel.sessionTokens')}</label><b>{fmtTok(tSum(s.tokens))}</b></div>
        {/* In a replay the star's size is the tokens spent so far, not the last 24 h. */}
        {!replay && <div><label>{t('gx.panel.24h')}</label><b>{fmtTok(s.tokens24h)}</b></div>}
        <div><label>{t('gx.panel.subagents')}</label><b>{s.subagentsActive}<em> / {s.subagentsTotal}</em></b></div>
        <div><label>{t('gx.panel.compactions')}</label><b>{s.compactions}</b></div>
        <div><label>{t('gx.panel.running')}</label><b>{fmtDur(at - s.startedAt)}</b></div>
        <div><label>{t('gx.panel.activity')}</label><b>{fmtAgo(s.lastActivity, at)}</b></div>
      </div>
      {ctx != null && (
        <div className="gx-ctx">
          <label>{t('gx.panel.context', { used: fmtTok(s.contextTokens!), limit: fmtTok(s.contextLimit!) })}</label>
          <div className="gx-bar"><i style={{ width: `${Math.min(100, ctx * 100)}%`, background: ctx > 0.85 ? '#FF6B8B' : col }} /></div>
        </div>
      )}
      <TokBars t={s.tokens} />
      {changes}
      <h4>{t('gx.panel.hierarchy')}</h4>
      <div className="gx-tree"><Tree s={s} node={s.root} eng={eng} onAgent={onAgent} /></div>
      <div className="gx-actions">
        <a className="gx-btn primary" href={href(`/session/${encodeURIComponent(s.sessionId)}`)}>{t('gx.panel.details')}</a>
        {!replay && <a className="gx-btn gx-btn--replay" href={href(`/replay/${encodeURIComponent(s.sessionId)}`)} title={t('gx.replay.openTitle')}>{t('gx.replay.open')}</a>}
        <a className="gx-btn" href={href('/analytics/sessions', { project: s.project })}>{t('gx.panel.allSessions', { project: s.project })}</a>
      </div>
    </aside>
  );
}

export function AgentPanel({ s, a, parent, eng, onAgent, onClose, now, changes }: { s: LiveSession; a: AgentNode; parent: AgentNode | null; eng: GalaxyEngine | null; onAgent: (id: string) => void; onClose?: () => void; now?: number; changes?: ReactNode }) {
  const at = now ?? Date.now();
  const col = eng?.colorOf(s.sessionId, a.id);
  return (
    <aside className="gx-panel" style={{ ['--acc' as string]: col }}>
      {onClose && <PanelClose onClose={onClose} />}
      <div className="gx-panel-head">
        <span className={`gx-status-chip ${a.status}`}>{statusWord(a.status)}</span>
        <h3 style={{ color: col }}>{a.type}</h3>
        <p>{t('gx.panel.level', { depth: a.depth, parent: parent ? (parent.depth ? parent.type : t('gx.panel.toManager')) : '—' })}</p>
        <div className="gx-meta">{prettyModel(a.model)}{a.effort && <> · {t('gx.panel.effort')} <b>{a.effort}</b></>}</div>
      </div>
      <h4>{t('gx.panel.task')}</h4>
      <p className="gx-task">{a.description ?? '—'}</p>
      <h4>{t('gx.panel.doingNow')}</h4>
      <p className="gx-now">{a.currentTool ?? '—'}</p>
      <h4>{t('gx.panel.lastThought')}</h4>
      <blockquote className="gx-quote">{a.lastText ? quote(a.lastText, 240) : '—'}</blockquote>
      <div className="gx-grid">
        <div><label>{t('gx.panel.tokens')}</label><b>{fmtTok(tSum(a.tokens))}</b></div>
        <div><label>{t('gx.panel.calls')}</label><b>{a.toolCalls}</b></div>
        <div><label>{t('gx.panel.workingFor')}</label><b>{fmtDur(at - a.startedAt)}</b></div>
        <div><label>{t('gx.panel.children')}</label><b>{a.children.length}</b></div>
        <div><label>{t('gx.panel.finishedChildren')}</label><b>{a.finishedChildren}</b></div>
        <div><label>{t('gx.panel.activity')}</label><b>{fmtAgo(a.lastActivity, at)}</b></div>
      </div>
      <TokBars t={a.tokens} />
      {changes}
      {a.children.length > 0 && (<><h4>{t('gx.panel.children')}</h4><div className="gx-tree">{a.children.map((c) => <Tree key={c.id} s={s} node={c} eng={eng} onAgent={onAgent} />)}</div></>)}
      <div className="gx-actions">
        <a className="gx-btn primary" href={href(`/session/${encodeURIComponent(s.sessionId)}`)}>{t('gx.panel.timeline')}</a>
        <a className="gx-btn" href={href('/analytics/subagents')}>{t('gx.panel.subagentAnalytics')}</a>
      </div>
    </aside>
  );
}

const LEGEND_ITEMS: MsgKey[] = ['gx.legend.star', 'gx.legend.planets', 'gx.legend.belt', 'gx.legend.events', 'gx.legend.waves', 'gx.legend.dim', 'gx.legend.cluster', 'gx.legend.gravity'];

/** Rows shown in a cluster's list; the rest is one click away on the sessions page. */
const CLUSTER_ROWS = 150;

export function ClusterPanel({ c, onReveal, pin, onClose }: { c: ClusterInfo; onReveal: (sessionId: string) => void; pin: PinState | null; onClose: () => void }) {
  const col = projectColor(c.project);
  const rows = c.sessions.slice(0, CLUSTER_ROWS);
  const more = c.sessions.length - rows.length;
  const status = (s: LiveSession) => (s.alive ? statusWord(s.status) : t('gx.status.stopped'));
  return (
    <aside className="gx-panel gx-panel--cluster" style={{ ['--acc' as string]: col }}>
      <PanelClose onClose={onClose} />
      <div className="gx-panel-head">
        <span className="gx-status-chip cluster">{t('gx.cluster.chip')}</span>
        <h3>{c.project}</h3>
        <p>{tp('gx.cluster.count', c.sessions.length)}</p>
        <div className="gx-meta">{t('gx.cluster.sub')}</div>
      </div>
      {pin && <PinRow pin={pin} />}
      <div className="gx-grid">
        <div><label>{t('gx.cluster.tokens')}</label><b>{fmtTok(c.tokens24h)}</b></div>
        <div><label>{t('gx.cluster.sessions')}</label><b>{c.sessions.length}</b></div>
        <div><label>{t('gx.cluster.live')}</label><b>{c.live}</b></div>
        <div><label>{t('gx.cluster.automatedL')}</label><b>{c.automated}</b></div>
      </div>
      {c.automated > 0 && <p className="gx-cl-hint">{t('gx.cluster.hint')}</p>}
      <h4>{t('gx.cluster.list')}</h4>
      <ul className="gx-cl-list">
        {rows.map((s) => {
          const title = s.title ?? s.name ?? s.sessionId.slice(0, 8);
          const detail = href(`/session/${encodeURIComponent(s.sessionId)}`);
          const body = (
            <>
              <span className="gx-cl-top">
                <b title={title}>{short(title, 46)}</b>
                <em>{fmtTok(s.tokens24h)}</em>
              </span>
              <span className="gx-cl-sub">
                <span>{s.project}</span>
                <span>{fmtAgo(s.lastActivity)}</span>
                <span className={`gx-cl-kind ${s.kind === 'automated' ? 'auto' : ''}`}>{t(s.kind === 'automated' ? 'gx.kind.automated' : 'gx.kind.interactive')}</span>
                <span className={`gx-cl-st ${s.alive ? s.status : 'stopped'}`}>{status(s)}</span>
              </span>
            </>
          );
          return (
            <li key={s.sessionId} className={s.alive ? 'live' : ''}>
              {s.alive ? (
                <button type="button" className="gx-cl-row" onClick={() => onReveal(s.sessionId)} title={t('gx.cluster.show')}>{body}</button>
              ) : (
                <a className="gx-cl-row" href={detail} title={t('gx.cluster.open')}>{body}</a>
              )}
              {s.alive && <a className="gx-cl-go" href={detail} title={t('gx.cluster.open')} aria-label={t('gx.cluster.open')}>↗</a>}
              <a className="gx-cl-go gx-cl-go--replay" href={href(`/replay/${encodeURIComponent(s.sessionId)}`)} title={t('gx.replay.openTitle')} aria-label={t('gx.replay.openTitle')}>▶</a>
            </li>
          );
        })}
      </ul>
      {more > 0 && <p className="gx-cl-more">{tp('gx.cluster.more', more)}</p>}
      <div className="gx-actions">
        <a className="gx-btn primary" href={href('/analytics/sessions', { project: c.project })}>{t('gx.cluster.all', { project: c.project })}</a>
      </div>
    </aside>
  );
}

export function Legend({ onClose }: { onClose: () => void }) {
  return (
    <div className="gx-legend" onClick={onClose}>
      <h4>{t('gx.legend.title')}</h4>
      <ul>
        {/* Static, trusted dictionary markup (<b> only). */}
        {LEGEND_ITEMS.map((k) => <li key={k} dangerouslySetInnerHTML={{ __html: t(k) }} />)}
      </ul>
      <small>{t('gx.legend.click')}</small>
    </div>
  );
}
