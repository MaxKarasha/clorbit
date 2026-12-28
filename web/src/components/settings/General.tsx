// Settings: do not disturb, interface, recommendations.
import { useEffect, useRef, useState } from 'react';
import { isSilenced, RECOMMEND_DAYS } from '@shared/settings';
import { LANGS, locale, setLang, t, tp, useLang } from '../../i18n';
import { fmtInt } from '../../lib/format';
import { resetLayout, updateSettings, useSettings } from '../../lib/settings';
import { Orbit, Row, Section } from './controls';

export function Dnd() {
  const s = useSettings();
  const d = s.dnd;
  const now = Date.now();
  const muted = d.mutedUntil && d.mutedUntil > now ? d.mutedUntil : null;
  const quietNow = isSilenced({ ...s, dnd: { ...d, enabled: false, mutedUntil: null } }, now);
  const clock = (ts: number) => new Date(ts).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
  return (
    <Section id="dnd" title={t('set.sec.dnd')}>
      <Row title={t('dnd.enabled')} desc={t('dnd.enabled.d')}>
        <Orbit on={d.enabled} onChange={(v) => updateSettings({ dnd: { enabled: v } })} label={t('dnd.enabled')} />
      </Row>
      {muted && (
        <div className="set-status">
          {t('dnd.mutedUntil', { time: clock(muted) })}{' '}
          <button type="button" className="set-btn" onClick={() => updateSettings({ dnd: { mutedUntil: null } })}>
            {t('dnd.unmute')}
          </button>
        </div>
      )}
      <Row title={t('dnd.quiet')} desc={t('dnd.quiet.d')}>
        <Orbit on={d.quietHours.enabled} onChange={(v) => updateSettings({ dnd: { quietHours: { enabled: v } } })} label={t('dnd.quiet')} />
      </Row>
      <div className={`set-hours ${d.quietHours.enabled ? '' : 'is-off'}`}>
        <label>
          <span>{t('dnd.from')}</span>
          <input type="time" value={d.quietHours.from} onChange={(e) => e.target.value && updateSettings({ dnd: { quietHours: { from: e.target.value } } })} />
        </label>
        <span className="set-hours__arc" aria-hidden />
        <label>
          <span>{t('dnd.to')}</span>
          <input type="time" value={d.quietHours.to} onChange={(e) => e.target.value && updateSettings({ dnd: { quietHours: { to: e.target.value } } })} />
        </label>
        {quietNow && <span className="set-status set-status--inline">{t('dnd.nowQuiet')}</span>}
      </div>
    </Section>
  );
}

export function Interface() {
  const s = useSettings();
  const lang = useLang();
  const [reset, setReset] = useState(false);
  const timer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const pinned = Object.keys(s.layout.pins).length;
  return (
    <Section id="interface" title={t('set.sec.interface')}>
      <Row title={t('ui.lang')}>
        <div className="segmented" role="radiogroup" aria-label={t('ui.lang')}>
          {LANGS.map((l) => (
            <button key={l} type="button" role="radio" aria-checked={lang === l} className={`segmented__btn ${lang === l ? 'is-active' : ''}`} onClick={() => setLang(l)}>
              {t(l === 'en' ? 'lang.en.title' : 'lang.uk.title')}
            </button>
          ))}
        </div>
      </Row>
      <Row title={t('ui.tour')} desc={t('ui.tour.d')}>
        <Orbit on={s.interface.autoTour} onChange={(v) => updateSettings({ interface: { autoTour: v } })} label={t('ui.tour')} />
      </Row>
      <Row title={t('ui.motion')} desc={t('ui.motion.d')}>
        <Orbit on={s.interface.reduceMotion} onChange={(v) => updateSettings({ interface: { reduceMotion: v } })} label={t('ui.motion')} />
      </Row>
      <Row title={t('ui.automated')} desc={t('ui.automated.d')}>
        <Orbit on={s.interface.showAutomated} onChange={(v) => updateSettings({ interface: { showAutomated: v } })} label={t('ui.automated')} />
      </Row>
      <Row title={t('ui.cowork')} desc={t('ui.cowork.d')}>
        <Orbit on={s.interface.showCowork} onChange={(v) => updateSettings({ interface: { showCowork: v } })} label={t('ui.cowork')} />
      </Row>
      <Row title={t('ui.gravity')} desc={t('ui.gravity.d')}>
        <Orbit on={s.layout.gravity} onChange={(v) => updateSettings({ layout: { gravity: v } })} label={t('ui.gravity')} />
      </Row>
      <Row title={t('ui.layout')} desc={<>{t('ui.layout.d')}{pinned > 0 && <> {tp('ui.layout.pinned', pinned)}.</>}</>}>
        <button
          type="button"
          className="set-btn"
          onClick={() => {
            resetLayout();
            setReset(true);
            window.clearTimeout(timer.current);
            timer.current = window.setTimeout(() => setReset(false), 1600);
          }}
        >
          {reset ? t('ui.layout.done') : t('ui.layout.btn')}
        </button>
      </Row>
    </Section>
  );
}

/** "Consider unused after N days" and the hidden recommendations. */
export function Recommendations() {
  const r = useSettings().recommendations;
  const [draft, setDraft] = useState(String(r.unusedDays));
  useEffect(() => setDraft(String(r.unusedDays)), [r.unusedDays]);
  const commit = () => {
    const n = Number(draft);
    if (Number.isFinite(n) && n > 0) updateSettings({ recommendations: { unusedDays: n } });
    else setDraft(String(r.unusedDays));
  };
  return (
    <Section id="recommendations" title={t('set.sec.recommendations')}>
      <Row title={t('rec.set.days')} desc={t('rec.set.days.d')}>
        <label className="set-num">
          <input
            type="number"
            min={RECOMMEND_DAYS.min}
            max={RECOMMEND_DAYS.max}
            step={1}
            value={draft}
            aria-label={t('rec.set.days')}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => e.key === 'Enter' && commit()}
          />
          <span>{t('rec.set.daysUnit')}</span>
        </label>
      </Row>
      <Row title={t('rec.set.hidden')} desc={t('rec.set.hidden.d')}>
        {r.dismissed.length ? (
          <button type="button" className="set-btn" onClick={() => updateSettings({ recommendations: { dismissed: [] } })}>
            {t('rec.set.showAll')} · <span className="mono">{fmtInt(r.dismissed.length)}</span>
          </button>
        ) : (
          <span className="set-row__desc">{t('rec.set.hiddenNone')}</span>
        )}
      </Row>
    </Section>
  );
}
