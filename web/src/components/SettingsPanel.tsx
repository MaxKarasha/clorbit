// The settings slide-over: focus trap, header and the sections (./settings/*). One instance at the app root.
import { useEffect, useRef, useState } from 'react';
import { t, useLang } from '../i18n';
import { closeSettings, loadAbout, takeSettingsSection, useSettingsOpen, useSettingsState } from '../lib/settings';
import { ProfileGlyph } from './ProfileButton';
import { Notifications } from './settings/Notifications';
import { Sounds } from './settings/Sounds';
import { Dnd, Interface, Recommendations } from './settings/General';
import { Editor, Terminal } from './settings/Apps';
import { Connection } from './settings/Connection';
import { Storage } from './settings/Storage';

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

function Panel() {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const { status, saveError } = useSettingsState();
  const demo = status === 'demo';
  const offline = status === 'offline';
  const [section] = useState(takeSettingsSection);
  useLang();

  useEffect(() => {
    closeRef.current?.focus({ preventScroll: true });
    if (!demo) void loadAbout();
    const onKey = (e: KeyboardEvent) => {
      // A confirmation on top of the panel has its own keys.
      if (document.querySelector('.confirm-scrim')) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        closeSettings();
        return;
      }
      if (e.key !== 'Tab' || !ref.current) return;
      const els = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null);
      if (!els.length) return;
      const first = els[0];
      const last = els[els.length - 1];
      if (e.shiftKey && (document.activeElement === first || !ref.current.contains(document.activeElement))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !ref.current.contains(document.activeElement))) {
        e.preventDefault();
        first.focus();
      }
    };
    // Capture: the galaxy also listens to Esc (one level up) and must not get this one.
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [demo]);

  return (
    <div className="setp-layer">
      <div className="setp-backdrop" onMouseDown={() => closeSettings()} aria-hidden />
      <div className="setp" role="dialog" aria-modal="true" aria-labelledby="setp-title" ref={ref}>
        <header className="setp__head">
          <span className="setp__mark" aria-hidden>
            <ProfileGlyph />
          </span>
          <div>
            <h2 id="setp-title">{t('set.title')}</h2>
            <p className={saveError ? 'setp__err' : ''}>
              {saveError ? t('set.saveFailed') : demo ? t('set.subDemo') : offline ? t('set.subOffline') : t('set.sub')}
            </p>
          </div>
          <button type="button" className="setp__close" ref={closeRef} onClick={() => closeSettings()} aria-label={t('set.close')} title={t('set.close')}>
            <svg viewBox="0 0 24 24" aria-hidden>
              <path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </button>
        </header>
        <div className="setp__body">
          <Notifications demo={demo} offline={offline} />
          <Sounds />
          <Dnd />
          <Interface />
          <Terminal demo={demo} />
          <Editor demo={demo} />
          <Recommendations />
          <Storage demo={demo} offline={offline} focus={section === 'storage'} />
          <Connection demo={demo} offline={offline} focus={section === 'connection'} />
        </div>
      </div>
    </div>
  );
}

export default function SettingsPanel() {
  const open = useSettingsOpen();
  return open ? <Panel /> : null;
}
