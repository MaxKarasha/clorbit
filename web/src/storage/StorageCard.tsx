// The one warning Clorbit gives about itself: its data has grown past the limit, and what can be done. It stays until
// something is freed or it is put off; nothing is deleted from here.
import { useEffect, useState } from 'react';
import type { StorageReport } from '@shared/api';
import { t, tp } from '../i18n';
import { useInbox } from '../inbox/store';
import { apiGet } from '../lib/api';
import { fmtBytes } from '../lib/format';
import { openSettings, updateSettings, useSetting } from '../lib/settings';
import { suggestions, type Suggestion } from './model';

export const suggestionText = (s: Suggestion): string =>
  s.kind === 'history' ? tp('sto.s.history', s.sessions, { period: periodText(s.months) }) : s.kind === 'events' ? t('sto.s.events', { days: s.days }) : t('sto.s.search');

/** 6 → "6 months", 12 → "1 year". */
export const periodText = (months: number): string => (months % 12 ? tp('sto.months', months) : tp('sto.years', months / 12));

export default function StorageCard() {
  const storage = useInbox((s) => s.snap?.storage);
  const enabled = useSetting((s) => s.notifications.storage_large.toast);
  return storage?.warn && enabled ? <Card bytes={storage.bytes} /> : null;
}

function Card({ bytes }: { bytes: number }) {
  const [report, setReport] = useState<StorageReport | null>(null);
  useEffect(() => {
    const ac = new AbortController();
    apiGet<StorageReport>('/api/storage', ac.signal).then(({ data }) => setReport(data)).catch(() => { /* the settings page can still be opened */ });
    return () => ac.abort();
  }, []);
  const later = () => updateSettings({ storage: { snoozedMb: Math.max(1, Math.round(bytes / 1048576)) } });
  const steps = report ? suggestions(report) : [];
  return (
    <div className="toast toast--storage" style={{ ['--acc' as string]: '#ff5c7a' }} role="alert">
      <div className="sto-card">
        <b>{t('sto.card.title', { size: fmtBytes(bytes) })}</b>
        <p>{steps.length ? t('sto.card.text') : t('sto.card.none')}</p>
        {steps.length > 0 && (
          <ul>
            {steps.map((s) => (
              <li key={s.kind}><span>{suggestionText(s)}</span><span className="mono">≈ {fmtBytes(s.frees)}</span></li>
            ))}
          </ul>
        )}
      </div>
      <div className="toast__actions">
        <button type="button" className="toast__act" onClick={(e) => openSettings(e.currentTarget, 'storage')}>{t('sto.card.open')}</button>
        <button type="button" className="toast__act" onClick={later} title={t('sto.card.laterTip')}>{t('sto.card.later')}</button>
      </div>
    </div>
  );
}
