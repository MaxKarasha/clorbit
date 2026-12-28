// Before (or after) a session's prompt cache expires: what coming back costs, and two prompts that make it cheaper.
import { useEffect, useState } from 'react';
import type { AgentChanges, LiveSession, SessionDetail } from '@shared/api';
import { CACHE_WARN_MIN_TOKENS } from '@shared/notify';
import { rewriteFactor } from '@shared/pause';
import { changesPath } from '../galaxy/AgentChanges';
import { t } from '../i18n';
import { apiGet } from '../lib/api';
import { copyText } from '../lib/clipboard';
import { compactPrompt, handoffPrompt } from '../lib/handoff';

type State = 'idle' | 'busy' | 'done' | 'failed';

function CopyButton({ label, title, className, make }: { label: string; title: string; className: string; make: () => string | Promise<string> }) {
  const [state, setState] = useState<State>('idle');
  useEffect(() => {
    if (state !== 'done' && state !== 'failed') return;
    const timer = window.setTimeout(() => setState('idle'), 2600);
    return () => window.clearTimeout(timer);
  }, [state]);
  const click = async () => {
    setState('busy');
    try { await copyText(await make()); setState('done'); } catch { setState('failed'); }
  };
  return (
    <button type="button" className={className} title={title} disabled={state === 'busy'} aria-live="polite" onClick={() => void click()}>
      {state === 'done' ? `✓ ${t('cmdk.copied')}` : state === 'failed' ? t('pause.failed') : label}
    </button>
  );
}

/** Copies a prompt that continues the work in a new session. */
export function HandoffButton({ sessionId, branch = null, className }: { sessionId: string; branch?: string | null; className: string }) {
  const make = async () => {
    const [d, c] = await Promise.all([
      apiGet<SessionDetail>(`/api/session/${encodeURIComponent(sessionId)}`),
      apiGet<AgentChanges>(changesPath(sessionId, 'all')).catch(() => null),
    ]);
    return handoffPrompt(d.data, c?.data ?? null, branch);
  };
  return <CopyButton label={t('pause.handoff')} title={t('pause.handoffTitle')} className={className} make={make} />;
}

/** Only for a paused session with a context worth saving; nothing otherwise. */
export function pauseMatters(s: LiveSession): boolean {
  return s.alive && s.status !== 'working' && !s.limitHit && !!s.cache && (s.cache.tokens ?? 0) >= CACHE_WARN_MIN_TOKENS;
}

export default function PauseHelp({ s, now, className }: { s: LiveSession; now: number; className: string }) {
  if (!pauseMatters(s)) return null;
  const c = s.cache!;
  const warm = c.expiresAt > now;
  return (
    <div className="pause">
      <p>{t(warm ? 'pause.warm' : 'pause.cold', { x: rewriteFactor(s.model, c.ttlMs) })}</p>
      <div className="pause__acts">
        {/* Compacting reads the whole context: worth it only while that is cheap. A session with an open dialog cannot take a command. */}
        {warm && s.status === 'idle' && <CopyButton label={t('pause.compact')} title={compactPrompt()} className={className} make={compactPrompt} />}
        <HandoffButton sessionId={s.sessionId} branch={s.gitBranch} className={className} />
      </div>
    </div>
  );
}
