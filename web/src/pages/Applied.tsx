// "Did it help?": recommendations marked as done, with the number each was about before and after.
import { useEffect } from 'react';
import type { AppliedMetric, AppliedResult } from '@shared/api';
import { t, tp, type MsgKey } from '../i18n';
import { cx, Panel } from '../components/ui';
import { useDismissed } from '../components/Recommendations';
import { useApi } from '../lib/api';
import { setDemoMarks } from '../mock/applied';
import { isDemo, useDemo } from '../lib/demo';
import { fmtDay, fmtInt, fmtPct, fmtTokens, fmtDecimal } from '../lib/format';
import { useSettings } from '../lib/settings';

const VALUE: Record<AppliedMetric, (n: number) => string> = {
  startup: fmtTokens, subStartup: fmtTokens, rebuilds: fmtTokens, bigResults: fmtTokens,
  compactions: fmtDecimal, rereads: fmtDecimal,
  topModel: (n) => fmtPct(n, 0), errors: fmtPct,
};

export default function Applied() {
  const demo = useDemo();
  const n = useSettings().recommendations.applied?.length ?? 0;
  // The demo has two marks of its own to show.
  return n || demo ? <List rev={n} /> : null;
}

function List({ rev }: { rev: number }) {
  const ids = useSettings().recommendations.applied ?? [];
  if (isDemo()) setDemoMarks(ids);
  const q = useApi<AppliedResult[]>(`/api/insights/applied?n=${rev}`);
  const { unapply } = useDismissed();
  const known = new Set(ids.map((a) => a.id));
  const list = (q.data ?? []).filter((r) => known.has(r.id) || r.id.startsWith('demo:')).sort((a, b) => b.at - a.at);
  // A mark is saved a moment after the click: ask again until the server knows it.
  const missing = !!q.data && ids.some((a) => !q.data!.some((r) => r.id === a.id));
  useEffect(() => {
    if (!missing) return;
    const timer = window.setTimeout(q.reload, 800);
    return () => window.clearTimeout(timer);
  }, [missing, q.data]);
  if (!list.length) return null;
  return (
    <Panel title={t('applied.title')} hint={t('applied.hint')}>
      <ul className="applied">
        {list.map((r) => (
          <li key={r.id} className={cx('applied__row', `applied__row--${r.status}`)}>
            <div className="applied__text">
              <b>{r.title}</b>
              <small>{t('applied.since', { date: fmtDay(r.at) })}{r.metric ? ` · ${t(`applied.m.${r.metric}` as MsgKey)}` : ''}</small>
            </div>
            <Verdict r={r} />
            <button type="button" disabled={!known.has(r.id)} className="btn btn--ghost btn--sm" onClick={() => unapply(r.id)} title={t('applied.undoTip')}>{t('applied.undo')}</button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Verdict({ r }: { r: AppliedResult }) {
  if (r.status === 'unmeasured' || !r.metric || r.before === null) return <span className="applied__val">{t('applied.unmeasured')}</span>;
  const f = VALUE[r.metric];
  if (r.status === 'collecting' || r.after === null) {
    const daily = r.need === 3;
    return <span className="applied__val">{t('applied.was', { v: f(r.before) })} · {tp(daily ? 'applied.needDays' : 'applied.needSessions', Math.max(1, r.need - r.have))}</span>;
  }
  const change = r.before ? (r.after - r.before) / r.before : null;
  return (
    <span className="applied__val">
      <span className="mono">{f(r.before)} → {f(r.after)}</span>
      <b className="applied__verdict">{r.status === 'same' ? t('applied.same') : `${change === null ? '' : `${change < 0 ? '−' : '+'}${fmtInt(Math.abs(change) * 100)}% · `}${t(r.status === 'better' ? 'applied.better' : 'applied.worse')}`}</b>
    </span>
  );
}
