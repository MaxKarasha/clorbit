// Settings → Sounds: themes, volume and the preview.
import { useEffect, useRef, useState } from 'react';
import { NOTIFY_EVENTS, SOUND_THEMES, type NotifyEventType, type SoundTheme } from '@shared/api';
import { t, type MsgKey } from '../../i18n';
import { updateSettings, useSettings } from '../../lib/settings';
import { EVENT_COLOR, eventLabel } from '../../notify/rules';
import { playSound } from '../../notify/sound';
import { Orbit, Row, Section } from './controls';

function ThemeWave({ theme }: { theme: SoundTheme }) {
  const d =
    theme === 'orbit'
      ? 'M2 12 C5 2, 8 2, 11 12 S17 20, 20 12 S25 7, 28 12 S32 14, 34 12 S38 11, 40 12 L46 12'
      : theme === 'minimal'
        ? 'M2 12 H8 M8 6 V18 M14 12 H18 M18 8 V16 M24 12 H27 M27 4 V20 M33 12 H36 M36 9 V15 M36 12 H46'
        : 'M2 12 H6 V5 H12 V19 H18 V5 H24 V19 H30 V8 H35 V16 H40 V12 H46';
  return (
    <svg className="set-theme__wave" viewBox="0 0 48 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

export function Sounds() {
  const s = useSettings();
  const snd = s.sound;
  const [playing, setPlaying] = useState<NotifyEventType | null>(null);
  const timer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const preview = (ev: NotifyEventType) => {
    playSound(ev, snd.theme, snd.volume, true);
    setPlaying(ev);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setPlaying(null), 900);
  };
  return (
    <Section id="sounds" title={t('set.sec.sounds')}>
      <Row title={t('snd.enabled')} desc={t('snd.enabled.d')}>
        <Orbit on={snd.enabled} onChange={(v) => updateSettings({ sound: { enabled: v } })} label={t('snd.enabled')} />
      </Row>
      <div className={`set-sub ${snd.enabled ? '' : 'is-off'}`}>
        <label className="set-vol">
          <span className="set-row__title">{t('snd.volume')}</span>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={Math.round(snd.volume * 100)}
            style={{ ['--fill' as string]: `${snd.volume * 100}%` }}
            onChange={(e) => updateSettings({ sound: { volume: Number(e.target.value) / 100 } })}
          />
          <output className="mono">{Math.round(snd.volume * 100)}</output>
        </label>
        <div className="set-themes" role="radiogroup" aria-label={t('snd.theme')}>
          {SOUND_THEMES.map((th) => (
            <button
              key={th}
              type="button"
              role="radio"
              aria-checked={snd.theme === th}
              className={`set-theme set-theme--${th} ${snd.theme === th ? 'is-on' : ''}`}
              onClick={() => updateSettings({ sound: { theme: th } })}
            >
              <ThemeWave theme={th} />
              <b>{t(`snd.theme.${th}` as MsgKey)}</b>
              <span>{t(`snd.theme.${th}.d` as MsgKey)}</span>
            </button>
          ))}
        </div>
        <div className="set-previews" aria-label={t('snd.preview')}>
          {NOTIFY_EVENTS.map((ev) => (
            <button
              key={ev}
              type="button"
              className={`set-chip ${playing === ev ? 'is-playing' : ''}`}
              style={{ ['--acc' as string]: EVENT_COLOR[ev] }}
              onClick={() => preview(ev)}
              aria-label={t('snd.previewEvent', { event: eventLabel(ev) })}
              title={t('snd.previewEvent', { event: eventLabel(ev) })}
            >
              <svg viewBox="0 0 12 12" aria-hidden>
                <path d="M3 2l7 4-7 4z" fill="currentColor" />
              </svg>
              {eventLabel(ev)}
            </button>
          ))}
        </div>
        <p className="set-hint">{t('snd.note')}</p>
      </div>
    </Section>
  );
}
