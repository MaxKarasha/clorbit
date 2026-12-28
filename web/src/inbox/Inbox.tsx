// "Waiting for you": every session that needs an answer in one list, longest wait first, and what happened since your
// last visit. Built from the snapshots the page already receives.
import { useEffect, useRef } from 'react';
import type { LiveSession, SinceReport } from '@shared/api';
import { HandoffButton, pauseMatters } from '../components/PauseHelp';
import TerminalButton from '../components/TerminalButton';
import { cx } from '../components/ui';
import { t, tp } from '../i18n';
import { fmtAgo, fmtDuration, fmtInt, fmtTokens } from '../lib/format';
import { href } from '../lib/router';
import { useSetting } from '../lib/settings';
import { useClock } from '../lib/useClock';
import { focusSession } from '../notify/feed';
import { queueOf, type QueueItem } from './model';
import { closeInbox, dismissFresh, openInbox, toggleInbox, useInbox } from './store';
import './inbox.css';

const READY_SHOWN = 8;
const SOON_MS = 10 * 60_000;

function cacheText(s: LiveSession, now: number): string {
  const tok = fmtTokens(s.cache!.tokens ?? 0);
  const left = s.cache!.expiresAt - now;
  return left > 0 ? t('ibx.cacheLeft', { left: fmtDuration(left), tok }) : t('ibx.cacheGone', { tok });
}

function useQueue(now: number): QueueItem[] {
  const snap = useInbox((s) => s.snap);
  const automated = useSetting((s) => s.interface.showAutomated);
  return snap ? queueOf(snap.sessions, now, automated) : [];
}

/** The top bar's button of the analytics pages: only there while somebody waits. */
export function InboxButton() {
  const open = useInbox((s) => s.open);
  const n = useQueue(Date.now()).filter((q) => q.kind === 'waiting').length;
  if (!n) return null;
  return (
    <button type="button" className="ibx-btn" onClick={toggleInbox} aria-expanded={open} title={t('ibx.title')} aria-label={`${t('ibx.title')}: ${n}`} data-inbox-toggle>
      <i aria-hidden /><span className="mono">{n}</span>
    </button>
  );
}

export default function Inbox() {
  const open = useInbox((s) => s.open);
  return open ? <Panel /> : null;
}

function Panel() {
  const now = useClock(5000);
  const queue = useQueue(now);
  const since = useInbox((s) => s.since);
  const ref = useRef<HTMLElement>(null);
  const waiting = queue.filter((q) => q.kind === 'waiting');
  const ready = queue.filter((q) => q.kind === 'ready');

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.focus({ preventScroll: true });
    const down = (e: MouseEvent) => {
      const el = e.target as Element;
      if (!ref.current?.contains(el) && !el.closest?.('[data-inbox-toggle], .cmdk-layer, .toasts')) closeInbox();
    };
    // Capture: the galaxy also listens to Esc and must not get this one.
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('.cmdk-layer, .setp-layer')) return;
      e.preventDefault();
      e.stopPropagation();
      closeInbox();
      before?.focus?.({ preventScroll: true });
    };
    document.addEventListener('mousedown', down);
    window.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('mousedown', down); window.removeEventListener('keydown', key, true); };
  }, []);

  return (
    <section className="ibx" ref={ref} tabIndex={-1} role="dialog" aria-label={t('ibx.title')}>
      <header className="ibx__head">
        <h2>{t('ibx.title')}</h2>
        <button type="button" className="ibx__close" onClick={closeInbox} aria-label={t('toast.close')} title={t('toast.close')}>×</button>
      </header>
      {waiting.length ? <ul className="ibx__list">{waiting.map((q) => <Row key={q.s.sessionId} q={q} now={now} />)}</ul> : <p className="ibx__none">{t('ibx.none')}</p>}
      {ready.length > 0 && (
        <>
          <h3>{t('ibx.ready')}</h3>
          <ul className="ibx__list">{ready.slice(0, READY_SHOWN).map((q) => <Row key={q.s.sessionId} q={q} now={now} />)}</ul>
          {ready.length > READY_SHOWN && <p className="ibx__none">{tp('ibx.moreReady', ready.length - READY_SHOWN)}</p>}
        </>
      )}
      {since && <Since r={since} />}
    </section>
  );
}

function Row({ q, now }: { q: QueueItem; now: number }) {
  const { s } = q;
  const go = () => { closeInbox(); focusSession(s.sessionId); };
  return (
    <li className={cx('ibx__row', `ibx__row--${q.kind}`)}>
      <button type="button" className="ibx__main" onClick={go} title={t('toast.open')}>
        <span className="ibx__top"><b>{s.project}</b><time>{q.kind === 'waiting' ? t('ibx.waits', { d: fmtDuration(Math.max(1000, now - s.statusSince)) }) : fmtAgo(s.statusSince, now)}</time></span>
        {s.title && <span className="ibx__title">{s.title}</span>}
        {q.ask && <span className={cx('ibx__ask', q.kind === 'waiting' && 'mono')}>{q.ask}</span>}
        {pauseMatters(s) && <small className={cx('ibx__cache', s.cache!.expiresAt - now < SOON_MS && 'is-soon')}>{cacheText(s, now)}</small>}
        {(q.agent || (q.kind === 'waiting' && s.statusReason)) && <small>{s.statusReason}{q.agent ? ` · ${q.agent}` : ''}</small>}
      </button>
      <div className="ibx__acts"><TerminalButton sessionId={s.sessionId} info={s.terminal} className="btn btn--sm" />{pauseMatters(s) && <HandoffButton sessionId={s.sessionId} branch={s.gitBranch} className="btn btn--ghost btn--sm" />}</div>
    </li>
  );
}

function Since({ r }: { r: SinceReport }) {
  return (
    <div className="ibx__since">
      <h3>{t('ibx.since', { ago: fmtAgo(r.since, r.now) })}</h3>
      <p>{sinceText(r)}</p>
      <ul>
        {r.sessions.map((s) => (
          <li key={s.sessionId}>
            <a href={href(`/session/${encodeURIComponent(s.sessionId)}`)} onClick={closeInbox}>{s.title ?? t('sessions.untitled')}</a>
            <small>{s.project} · {fmtTokens(s.tokens)}{s.subagents ? ` · ${tp('ibx.subagents', s.subagents)}` : ''} · {t(`gx.status.${s.status}`)}</small>
          </li>
        ))}
      </ul>
    </div>
  );
}

const sinceText = (r: SinceReport) =>
  `${tp('ibx.sinceSessions', r.sessionsTotal)} · ${t('ibx.sinceTokens', { n: fmtTokens(r.tokens) })}${r.automated.sessions ? ` · ${tp('ibx.sinceAuto', r.automated.sessions, { count: fmtInt(r.automated.sessions) })}` : ''}`;

/** One quiet card after an absence; the details are in the panel. */
export function WelcomeBack() {
  const fresh = useInbox((s) => s.fresh);
  const since = useInbox((s) => s.since);
  useEffect(() => {
    if (!fresh) return;
    const timer = window.setTimeout(dismissFresh, 20_000);
    return () => window.clearTimeout(timer);
  }, [fresh]);
  if (!fresh || !since) return null;
  return (
    <div className="toast" role="status">
      <button type="button" className="toast__main" onClick={openInbox} data-inbox-toggle>
        <span className="toast__sig" aria-hidden />
        <span className="toast__text">
          <span className="toast__kind">{t('ibx.since', { ago: fmtAgo(since.since, since.now) })}</span>
          <span className="toast__body">{sinceText(since)}</span>
        </span>
      </button>
      <div className="toast__actions">
        <button type="button" className="toast__close" onClick={dismissFresh} aria-label={t('toast.close')} title={t('toast.close')}>×</button>
      </div>
    </div>
  );
}
