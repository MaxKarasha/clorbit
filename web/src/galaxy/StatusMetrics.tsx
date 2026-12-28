// The metrics of the galaxy's status bar: tokens, speed, plan and limits, sessions, subagents, cache.
import type { LiveSnapshot, WindowForecast } from '@shared/api';
import { dataFiveHour, fiveHourWindow } from '@shared/plan';
import PlanBadge, { planLabel } from '../components/PlanBadge';
import { t } from '../i18n';
import { forecastView, SEV_COLOR, whenText, type Severity } from '../lib/forecast';
import { toggleInbox } from '../inbox/store';
import { openSettings } from '../lib/settings';
import { fmtPct, fmtTok, tSum } from './format';

function Spark({ data }: { data: number[] }) {
  const max = Math.max(1, ...data);
  const w = 96, h = 26;
  const pts = data.map((v, i) => `${(i / Math.max(1, data.length - 1)) * w},${h - (v / max) * (h - 3) - 1}`).join(' ');
  return (
    <svg className="gx-spark" width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
      <defs><linearGradient id="sg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#7FD6FF" stopOpacity=".55" /><stop offset="1" stopColor="#7FD6FF" stopOpacity="0" /></linearGradient></defs>
      <polygon points={`0,${h} ${pts} ${w},${h}`} fill="url(#sg)" />
      <polyline points={pts} fill="none" stroke="#9FE3FF" strokeWidth="1.4" />
    </svg>
  );
}

const clampPct = (v: number) => Math.min(100, Math.max(0, v));
/** Calm → amber → red by the used share (the same thresholds the rings used). */
const rampColor = (pct: number | null) => (pct == null ? '#56607A' : pct > 85 ? '#FF6B8B' : pct > 60 ? '#FFD66B' : '#7FE0C4');

/**
 * One subscription window as a horizontal gauge: the fill is the used %, coloured along a calm → amber → red
 * ramp laid over the whole scale; a hatched stretch runs on to the projected % at the reset, where a thin
 * marker sits. The forecast line ("runs out at 14:20" / "resets Fri 05:57") is under it.
 */
function LimitBar({ f, pct, resetsAt, label, now }: { f: WindowForecast | null | undefined; pct: number | null; resetsAt: number | null; label: string; now: number }) {
  // A server without the forecast (older than 0.3): the plain bar with the reset time.
  const v = f
    ? forecastView(f, label, now)
    : { sub: resetsAt ? t('gx.bar.resets', { at: whenText(resetsAt, now) }) : '', sev: 'none' as Severity, tick: null, title: '' };
  const used = f?.pct ?? pct;
  const fill = used == null ? 0 : clampPct(used);
  const tick = v.tick == null ? null : clampPct(v.tick);
  const markCol = v.sev === 'none' ? '#E6EBF5' : SEV_COLOR[v.sev];
  const col = rampColor(used);
  return (
    <div className={`gx-lim gx-lim--${v.sev}`} title={v.title || undefined}>
      <div className="gx-lim__top">
        <b>{label}</b>
        <span className="gx-lim__pct" style={{ color: col }}>{used == null ? '—' : Math.round(used)}<small>%</small></span>
      </div>
      <div
        className="gx-lim__track"
        role="meter"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={used == null ? undefined : Math.round(used)}
        aria-label={t('gx.bar.meter', { w: label, pct: used == null ? '—' : Math.round(used) })}
      >
        {tick != null && tick > fill + 0.5 && <span className="gx-lim__proj" style={{ left: `${fill}%`, width: `${tick - fill}%`, color: markCol }} />}
        {fill > 0 && (
          <span
            className="gx-lim__fill"
            style={{ width: `${fill}%`, backgroundSize: `${(100 / Math.max(fill, 1)) * 100}% 100%`, color: col }}
          />
        )}
        {tick != null && <i className="gx-lim__mark" style={{ left: `${tick}%`, color: markCol }} />}
      </div>
      <span className={`gx-lim__sub gx-fc--${v.sev}`}>{v.sub || '\u00a0'}</span>
    </div>
  );
}

/** A window the plan does not have (Ultra: no 5-hour limit): an open-ended scale marked ∞. */
function NoWindowBar({ label, from, plan }: { label: string; from: 'data' | 'plan' | null; plan: string }) {
  const title = from === 'plan' ? t('gx.lim.noWindowPlan', { plan: plan || '—' }) : t('gx.lim.noWindowData');
  return (
    <div className="gx-lim gx-lim--inf" title={title}>
      <div className="gx-lim__top"><b>{label}</b><span className="gx-lim__pct gx-lim__inf" aria-hidden>∞</span></div>
      <div className="gx-lim__track gx-lim__track--inf" role="img" aria-label={title} />
      <span className="gx-lim__sub">{t('gx.lim.noWindow')}</span>
    </div>
  );
}

const connectLink = () => (
  <>
    {t('gx.bar.noSource')} ·{' '}
    <button type="button" className="gx-linkbtn" onClick={(e) => openSettings(e.currentTarget, 'connection')}>{t('gx.bar.connect')}</button>
  </>
);

/**
 * The bars without a source: empty dashed scales and the way to connect one. When the plan is known
 * to have no 5-hour window, that bar shows ∞ (from the plan) and the 7-day bar carries the link.
 */
function GhostBars({ fiveHourNone, plan }: { fiveHourNone: boolean; plan: string }) {
  const ghost = (w: string, link: boolean) => (
    <div key={w} className="gx-lim" title={t('gx.bar.noSourceTitle')}>
      <div className="gx-lim__top"><b>{w}</b><span className="gx-lim__pct">—</span></div>
      <div className="gx-lim__track" aria-hidden />
      {link && <span className="gx-lim__sub">{connectLink()}</span>}
    </div>
  );
  if (fiveHourNone) {
    return (
      <div className="gx-lims gx-lims--ghost">
        <NoWindowBar label={t('gx.bar.5h')} from="plan" plan={plan} />
        {ghost(t('gx.bar.7d'), true)}
      </div>
    );
  }
  return (
    <div className="gx-lims gx-lims--ghost">
      {ghost(t('gx.bar.5h'), false)}
      {ghost(t('gx.bar.7d'), false)}
      <span className="gx-lims__hint" title={t('gx.bar.noSourceTitle')}>{connectLink()}</span>
    </div>
  );
}

/** The metrics of the HUD bar, in priority order; lower-priority ones give way on narrow screens (galaxy.css). */
export default function StatusMetrics({ snap }: { snap: LiveSnapshot }) {
  const tt = snap.totals;
  const L = snap.limits;
  const F = snap.limitsForecast?.source === 'statusline' ? snap.limitsForecast : null;
  // Data from the status line wins; without a reading, the plan table says whether a 5 h window exists.
  const w5 = fiveHourWindow(F?.fiveHour.noWindow ? 'none' : dataFiveHour(L), snap.plan);
  const planName = planLabel(snap.plan);
  return (
    <>
      <div className="gx-metric tokens">
        <label>{t('gx.bar.tokens24h')}</label>
        <div className="gx-row"><strong>{fmtTok(tSum(tt.tokens24h))}</strong><Spark data={tt.burnSeries} /></div>
        <span>{t('gx.bar.todayOut', { today: fmtTok(tSum(tt.tokensToday)), out: fmtTok(tt.tokens24h.output) })}</span>
      </div>
      <div className="gx-metric speed">
        <label>{t('gx.bar.speed')}</label>
        <strong>{fmtTok(tt.burnPerMin)}<em>{t('gx.bar.perMin')}</em></strong>
        <span>{t('gx.bar.last10')}</span>
      </div>
      <div className="gx-metric limits">
        <div className="gx-lim-head">
          <label>{t('gx.bar.plan')}</label>
          <PlanBadge plan={snap.plan} />
        </div>
        {L ? (
          <div className="gx-lims">
            {w5.state === 'none'
              ? <NoWindowBar label={t('gx.bar.5h')} from={w5.from} plan={planName} />
              : <LimitBar f={F?.fiveHour} pct={L.fiveHourPct} resetsAt={L.fiveHourResetsAt} label={t('gx.bar.5h')} now={snap.now} />}
            <LimitBar f={F?.sevenDay} pct={L.sevenDayPct} resetsAt={L.sevenDayResetsAt} label={t('gx.bar.7d')} now={snap.now} />
          </div>
        ) : (
          <GhostBars fiveHourNone={w5.state === 'none'} plan={planName} />
        )}
      </div>
      <div className="gx-metric sessions">
        <label>{t('gx.bar.sessions')}</label>
        <strong>{tt.activeSessions}<em>{t('gx.bar.live')}</em></strong>
        {/* Waiting comes first: it is the part that must survive a narrow bar. */}
        <span>
          {tt.waitingSessions > 0 && (
            <button type="button" className="gx-waitbtn" onClick={toggleInbox} title={t('ibx.title')} data-inbox-toggle>
              <i className="dot wait" />{t('gx.bar.waiting', { n: tt.waitingSessions })}
            </button>
          )}
          <i className="dot work" />{t('gx.bar.working', { n: tt.workingSessions })}
        </span>
      </div>
      <div className="gx-metric subagents">
        <label>{t('gx.bar.subagents')}</label>
        <strong>{tt.workingSubagents}<em>{t('gx.bar.now')}</em></strong>
        <span>{t('gx.bar.finished24h', { n: tt.finishedSubagents24h })}</span>
      </div>
      <div className="gx-metric cache">
        <label>{t('gx.bar.cache')}</label>
        <strong>{fmtPct(tt.cacheHitRate24h)}</strong>
        <span>{t('gx.bar.projects24h', { n: tt.projects24h })}</span>
      </div>
    </>
  );
}
