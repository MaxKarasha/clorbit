// The profile button at the right end of the top bar; opens the profile menu.
import { useRef, useState } from 'react';
import { isSilenced } from '@shared/settings';
import { t } from '../i18n';
import { useSettings, useSettingsOpen } from '../lib/settings';
import ProfileMenu, { type GalaxyMenuItems } from './ProfileMenu';

export function ProfileGlyph() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="prof__glyph">
      <circle cx="12" cy="9.2" r="3.1" fill="currentColor" />
      <path d="M6.4 18.2c.9-2.6 3-4 5.6-4s4.7 1.4 5.6 4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <ellipse cx="12" cy="12" rx="10.4" ry="4.2" fill="none" stroke="currentColor" strokeOpacity=".45" strokeWidth="1" transform="rotate(-28 12 12)" />
      <circle cx="20.6" cy="7.4" r="1.5" className="prof__moon" />
    </svg>
  );
}

export function ProfileButton({ className = '', galaxy }: { className?: string; galaxy?: GalaxyMenuItems }) {
  const s = useSettings();
  const panelOpen = useSettingsOpen();
  const [menu, setMenu] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const quiet = isSilenced(s);
  const label = quiet ? t('set.openDnd') : t('pm.open');
  const close = (refocus: boolean) => {
    setMenu(false);
    if (refocus) btn.current?.focus();
  };
  return (
    <span className="pm-wrap">
      <button
        ref={btn}
        type="button"
        className={`prof ${quiet ? 'prof--quiet' : ''} ${className}`}
        aria-haspopup="menu"
        aria-expanded={menu || panelOpen}
        aria-label={label}
        title={label}
        onClick={() => setMenu((m) => !m)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setMenu(true);
          }
        }}
      >
        <ProfileGlyph />
        {quiet && <span className="prof__dnd" aria-hidden />}
      </button>
      {menu && <ProfileMenu anchor={btn.current} galaxy={galaxy} onClose={close} />}
    </span>
  );
}
