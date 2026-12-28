// Settings → Notifications: the events × channels matrix, browser permission, system notifications.
import { useEffect, useState, type ReactNode } from 'react';
import { NOTIFY_EVENTS, type NotifyChannel, type NotifyEventType, type NotifyRule } from '@shared/api';
import { t, type MsgKey } from '../../i18n';
import { sendTestNotification, updateSettings, useAbout, useSettings } from '../../lib/settings';
import { EVENT_COLOR, eventLabel } from '../../notify/rules';
import { Orbit, Section } from './controls';

const ICONS: Record<NotifyChannel, ReactNode> = {
  sound: <path d="M4 9.5h3l4-3.5v12l-4-3.5H4zM15 9a4 4 0 0 1 0 6M17.5 6.5a7.5 7.5 0 0 1 0 11" />,
  browser: <path d="M3.5 5.5h17v13h-17zM3.5 9h17M6.5 7.2h.01M9 7.2h.01" />,
  toast: <path d="M5 12.5h12.5v6H5zM7.5 9h12v6M10 5.5h11v6" />,
  system: <path d="M3.5 4.5h17v11h-17zM9 19.5h6M12 15.5v4" />,
};
const CHANNELS: NotifyChannel[] = ['sound', 'browser', 'toast', 'system'];

function ChannelIcon({ ch }: { ch: NotifyChannel }) {
  return (
    <svg viewBox="0 0 24 24" className="nmx__icon" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      {ICONS[ch]}
    </svg>
  );
}

function EyeOff() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
      <path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6z" />
      <path d="M4 20 20 4" />
    </svg>
  );
}

function useNotificationPermission(): [NotificationPermission | 'unsupported', () => void] {
  const get = (): NotificationPermission | 'unsupported' => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);
  const [p, setP] = useState(get);
  useEffect(() => {
    const onVis = () => setP(get());
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('focus', onVis);
    };
  }, []);
  const request = () => {
    if (typeof Notification === 'undefined') return;
    try {
      void Promise.resolve(Notification.requestPermission())
        .then((r) => setP(r))
        .catch(() => setP(get()));
    } catch {
      setP(get());
    }
  };
  return [p, request];
}

export function Notifications({ demo, offline }: { demo: boolean; offline: boolean }) {
  const s = useSettings();
  const about = useAbout();
  const [perm, requestPerm] = useNotificationPermission();
  const [test, setTest] = useState<'idle' | 'sending' | 'sent' | 'limited' | 'failed'>('idle');
  const sysOk = !!about?.system.available;
  const set = (ev: NotifyEventType, patch: Partial<NotifyRule>) => updateSettings({ notifications: { [ev]: patch } });
  const chLabel = (ch: NotifyChannel) => t(`ntf.ch.${ch}` as MsgKey);
  return (
    <Section id="notifications" title={t('set.sec.notifications')}>
      <table className="nmx">
        <thead>
          <tr>
            <th scope="col" className="nmx__ev" />
            {CHANNELS.map((ch) => (
              <th key={ch} scope="col" title={t(`ntf.ch.${ch}.t` as MsgKey)}>
                <ChannelIcon ch={ch} />
                <span>{chLabel(ch)}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {NOTIFY_EVENTS.map((ev) => {
            const r = s.notifications[ev];
            const name = eventLabel(ev);
            const color = EVENT_COLOR[ev];
            return (
              <tr key={ev} style={{ ['--acc' as string]: color }}>
                <th scope="row" className="nmx__ev">
                  <span className="nmx__dot" aria-hidden />
                  <span className="nmx__name">{name}</span>
                  <span className="nmx__desc">{t(`ntf.ev.${ev}.d` as MsgKey)}</span>
                </th>
                <td>
                  <Orbit on={r.sound} onChange={(v) => set(ev, { sound: v })} label={t('ntf.cell', { event: name, channel: chLabel('sound') })} color={color} />
                </td>
                <td className="nmx__browser">
                  <Orbit on={r.browser} onChange={(v) => set(ev, { browser: v })} label={t('ntf.cell', { event: name, channel: chLabel('browser') })} color={color} disabled={demo} />
                  {r.browser && !demo && (
                    <button
                      type="button"
                      className={`nmx__hidden ${r.browserHiddenOnly ? 'is-on' : ''}`}
                      aria-pressed={r.browserHiddenOnly}
                      aria-label={`${name}: ${t('ntf.hiddenOnly')}`}
                      title={t('ntf.hiddenOnly')}
                      onClick={() => set(ev, { browserHiddenOnly: !r.browserHiddenOnly })}
                    >
                      <EyeOff />
                    </button>
                  )}
                </td>
                <td>
                  <Orbit on={r.toast} onChange={(v) => set(ev, { toast: v })} label={t('ntf.cell', { event: name, channel: chLabel('toast') })} color={color} />
                </td>
                <td>
                  <Orbit on={r.system && sysOk} onChange={(v) => set(ev, { system: v })} label={t('ntf.cell', { event: name, channel: chLabel('system') })} color={color} disabled={!sysOk || demo} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="set-legend">
        <span className="set-legend__eye"><EyeOff /></span> {t('ntf.hiddenOnly')}. {sysOk && t('ntf.dedupe')}
      </p>

      <div className="set-note-list">
        <div className={`set-note ${perm === 'granted' && !demo ? 'set-note--ok' : ''}`}>
          <ChannelIcon ch="browser" />
          <div>
            {demo ? (
              t('ntf.perm.demo')
            ) : perm === 'granted' ? (
              t('ntf.perm.granted')
            ) : perm === 'denied' ? (
              t('ntf.perm.denied')
            ) : perm === 'unsupported' ? (
              t('ntf.perm.unsupported')
            ) : (
              <>
                {t('ntf.perm.default')}{' '}
                <button type="button" className="set-btn set-btn--accent" onClick={requestPerm}>
                  {t('ntf.perm.allow')}
                </button>
              </>
            )}
          </div>
        </div>
        {!demo && (
          <div className={`set-note ${sysOk ? 'set-note--ok' : ''}`}>
            <ChannelIcon ch="system" />
            <div>
              {offline || !about ? (
                t('ntf.sys.offline')
              ) : sysOk ? (
                <>
                  {t('ntf.sys.on', { tool: about.system.tool ?? '' })} {about.system.platform === 'darwin' && t('ntf.sys.mac')}{' '}
                  <button
                    type="button"
                    className="set-btn"
                    disabled={test === 'sending'}
                    onClick={async () => {
                      setTest('sending');
                      setTest(await sendTestNotification());
                    }}
                  >
                    {t('ntf.sys.test')}
                  </button>
                  {test === 'sent' && <span className="set-flash"> {t('ntf.sys.sent')}</span>}
                  {test === 'limited' && <span className="set-flash"> {t('ntf.sys.limited')}</span>}
                  {test === 'failed' && <span className="set-flash set-flash--bad"> {t('ntf.sys.failed')}</span>}
                </>
              ) : (
                t('ntf.sys.off')
              )}
            </div>
          </div>
        )}
      </div>
    </Section>
  );
}

/** A tiny drawing of each theme's waveform: a decaying sine, ticks, a square wave. */
