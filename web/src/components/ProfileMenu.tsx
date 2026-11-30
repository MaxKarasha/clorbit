// The profile menu: the glyph opens a small dropdown with Settings, the language and — on the galaxy —
// the Cowork, auto tour and legend toggles that used to crowd the top bars.
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { LANGS, setLang, t, useLang } from '../i18n';
import { openSettings } from '../lib/settings';
import { menuKeyNav } from './profileMenuNav';

export interface GalaxyMenuItems {
  tour: { on: boolean; set(v: boolean): void };
  /** Only when Cowork sessions exist. */
  cowork?: { on: boolean; set(v: boolean): void };
  legend(): void;
}

function Check({ on }: { on: boolean }) {
  return <span className={`pm__check${on ? ' is-on' : ''}`} aria-hidden />;
}

export default function ProfileMenu({
  anchor,
  galaxy,
  onClose,
}: {
  anchor: HTMLElement | null;
  galaxy?: GalaxyMenuItems;
  onClose(refocus: boolean): void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const lang = useLang();

  const items = () => [...(ref.current?.querySelectorAll<HTMLElement>('[data-mi]') ?? [])];

  useEffect(() => {
    items()[0]?.focus();
    const down = (e: MouseEvent) => {
      const el = e.target as Node;
      if (ref.current?.contains(el) || anchor?.contains(el)) return;
      onClose(false);
    };
    document.addEventListener('mousedown', down);
    return () => document.removeEventListener('mousedown', down);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onKey = (e: KeyboardEvent) => {
    const list = items();
    const i = list.indexOf(document.activeElement as HTMLElement);
    const r = menuKeyNav(Math.max(0, i), e.key, list.length);
    if (r === null) return;
    e.preventDefault();
    if (r === 'close') onClose(true);
    else list[r]?.focus();
  };

  const run = (fn: () => void, close = true) => () => {
    fn();
    if (close) onClose(false);
  };

  const row = (label: string, ctl: ReactNode) => (
    <div className="pm__row" role="none">
      <span className="pm__label">{label}</span>
      {ctl}
    </div>
  );

  return (
    <div ref={ref} className="pm" role="menu" aria-label={t('pm.title')} onKeyDown={onKey}>
      <button type="button" role="menuitem" data-mi className="pm__item" onClick={run(() => openSettings(anchor))}>
        <span>{t('pm.settings')}</span>
      </button>
      {row(
        t('lang.switch'),
        <span className="pm__seg" role="group" aria-label={t('lang.switch')}>
          {LANGS.map((l) => (
            <button
              key={l}
              type="button"
              role="menuitemradio"
              aria-checked={lang === l}
              data-mi
              className={`pm__segbtn${lang === l ? ' is-active' : ''}`}
              title={t(l === 'en' ? 'lang.en.title' : 'lang.uk.title')}
              onClick={run(() => setLang(l), false)}
            >
              {t(l === 'en' ? 'lang.en' : 'lang.uk')}
            </button>
          ))}
        </span>,
      )}
      {galaxy && (
        <>
          <div className="pm__sep" role="separator" />
          {galaxy.cowork && (
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={galaxy.cowork.on}
              data-mi
              className="pm__item"
              title={t(galaxy.cowork.on ? 'gx.nav.coworkOnTitle' : 'gx.nav.coworkOffTitle')}
              onClick={run(() => galaxy.cowork!.set(!galaxy.cowork!.on), false)}
            >
              <span>{t('gx.nav.cowork')}</span>
              <Check on={galaxy.cowork.on} />
            </button>
          )}
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={galaxy.tour.on}
            data-mi
            className="pm__item"
            title={t('gx.nav.tourTitle')}
            onClick={run(() => galaxy.tour.set(!galaxy.tour.on), false)}
          >
            <span>{t('gx.nav.tour')}</span>
            <Check on={galaxy.tour.on} />
          </button>
          <button type="button" role="menuitem" data-mi className="pm__item" onClick={run(galaxy.legend)}>
            <span>{t('pm.legend')}</span>
            <span className="pm__kbd" aria-hidden>?</span>
          </button>
        </>
      )}
      <div className="pm__sep" role="separator" />
      <div className="pm__foot" role="none">
        Clorbit <span className="mono">{__CLORBIT_VERSION__}</span>
      </div>
    </div>
  );
}
