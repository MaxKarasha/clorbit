// Settings → Connection: a read-only summary of the server, hooks, limits source, plan and store.
import { useEffect, useRef, type ReactNode } from 'react';
import type { Plan } from '@shared/api';
import { t } from '../../i18n';
import { fmtAgo, fmtInt } from '../../lib/format';
import { useAbout } from '../../lib/settings';
import { MOCK_PLAN } from '../../mock/limits';
import LimitsHowTo from '../LimitsHowTo';
import PlanBadge, { planLabel, planSince } from '../PlanBadge';
import { Section } from './controls';

/** "«Max · 20×» since Feb 2026" with where it comes from; or why there is none. */
function PlanLine({ plan, demo = false }: { plan: Plan | null; demo?: boolean }) {
  if (!plan || !planLabel(plan)) return <span className="set-plan__none">{t('con.plan.none')}</span>;
  const since = planSince(plan);
  return (
    <span className="set-plan">
      <PlanBadge plan={plan} />
      {since && <span>{t('con.plan.since', { date: since })}</span>}
      <span className="set-dl__how">{t(demo ? 'con.plan.demo' : 'con.plan.src')}</span>
    </span>
  );
}

export function Connection({ demo, offline, focus }: { demo: boolean; offline: boolean; focus: boolean }) {
  const a = useAbout();
  const ref = useRef<HTMLDivElement>(null);
  const scrolled = useRef(false);
  // Opened from "how to connect": bring this section into view once its content is there.
  useEffect(() => {
    if (!focus || scrolled.current || (!a && !demo && !offline)) return;
    scrolled.current = true;
    const el = ref.current;
    if (!el) return;
    el.scrollIntoView({ block: 'start', behavior: 'smooth' });
    el.classList.add('set-sec--flash');
    const id = window.setTimeout(() => el.classList.remove('set-sec--flash'), 1800);
    return () => window.clearTimeout(id);
  }, [focus, a, demo, offline]);
  let body: ReactNode;
  if (demo) {
    body = (
      <>
        <p className="set-hint">{t('con.demo')}</p>
        <dl className="set-dl">
          <dt>{t('con.plan')}</dt>
          <dd><PlanLine plan={MOCK_PLAN} demo /></dd>
        </dl>
      </>
    );
  }
  else if (offline || !a) body = <p className="set-hint">{t('con.offline')}</p>;
  else {
    const hooks = a.hooks.pluginEnabled
      ? a.hooks.lastEventAt
        ? t('con.hooks.events', { ago: fmtAgo(a.hooks.lastEventAt) })
        : t('con.hooks.on')
      : a.hooks.eventsReceived
        ? t('con.hooks.eventsOnly')
        : t('con.hooks.off');
    body = (
      <dl className="set-dl">
        <dt>{t('con.version')}</dt>
        <dd className="mono">Clorbit {a.version}</dd>
        {'plan' in a && (
          <>
            <dt>{t('con.plan')}</dt>
            <dd><PlanLine plan={a.plan ?? null} /></dd>
          </>
        )}
        <dt>{t('con.dataDir')}</dt>
        <dd className="mono set-dl__path" title={a.dataDir}>{a.dataDir}</dd>
        <dt>{t('con.hooks')}</dt>
        <dd>
          <i className={`set-led ${a.hooks.pluginEnabled || a.hooks.eventsReceived ? 'on' : ''}`} aria-hidden />
          {hooks}
        </dd>
        <dt>{t('con.limits')}</dt>
        <dd>
          <i className={`set-led ${a.limits.capture ? 'on' : ''}`} aria-hidden />
          {a.limits.capture ? t('con.limits.on', { ago: a.limits.updatedAt ? fmtAgo(a.limits.updatedAt) : '—' }) : t('con.limits.off')}
        </dd>
        {!a.limits.capture && (
          <dd className="set-dl__wide">
            <LimitsHowTo />
          </dd>
        )}
        <dt>{t('con.store')}</dt>
        <dd>
          {a.store.enabled
            ? t('con.store.v', { files: fmtInt(a.store.fileSummaries), archived: fmtInt(a.store.archived), hooks: fmtInt(a.store.hookEvents), limits: fmtInt(a.store.limits) })
            : t('con.store.off')}
        </dd>
      </dl>
    );
  }
  return (
    <div ref={ref} className="set-sec-anchor">
      <Section id="connection" title={t('set.sec.connection')}>
        {body}
      </Section>
    </div>
  );
}
