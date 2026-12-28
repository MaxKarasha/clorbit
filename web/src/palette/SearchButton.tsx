import { t } from '../i18n';
import { openPalette, SHORTCUT } from './open';

/** The search button of the top bars: opens the ⌘K palette. */
export default function SearchButton({ className = '' }: { className?: string }) {
  return (
    <button type="button" className={`cmdk-btn ${className}`} onClick={openPalette} title={t('cmdk.open')} aria-label={t('cmdk.open')} aria-keyshortcuts="Meta+K Control+K">
      <svg viewBox="0 0 20 20" aria-hidden>
        <circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path d="M13 13l4 4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
      <kbd aria-hidden>{SHORTCUT}</kbd>
    </button>
  );
}
