// Settings → Storage: what Clorbit's own data takes on disk, how long tool events are kept, and the manual cleanups.
import { useState } from 'react';
import type { StorageAction, StorageReport } from '@shared/api';
import { TOOL_DAYS } from '@shared/settings';
import { t, tp } from '../../i18n';
import { useApi } from '../../lib/api';
import { fmtBytes, fmtDate, fmtInt } from '../../lib/format';
import { flushSettings, updateSettings, useSettings } from '../../lib/settings';
import { useSectionFocus } from '../../lib/useSectionFocus';
import { cleanStorage } from '../../storage/api';
import { periodText } from '../../storage/StorageCard';
import ConfirmDialog from '../ConfirmDialog';
import { Row, Section } from './controls';

interface Ask { title: string; body: string; ok: string; run: () => Promise<StorageAction> }

export function Storage({ demo, offline, focus }: { demo: boolean; offline: boolean; focus: boolean }) {
  const q = useApi<StorageReport>(offline ? null : '/api/storage');
  const ref = useSectionFocus(focus, !!q.data || offline);
  return (
    <div ref={ref} className="set-sec-anchor">
      <Section id="storage" title={t('set.sec.storage')}>
        {offline || (!q.data && q.error) ? <p className="set-hint">{t('con.offline')}</p> : q.data ? <Body r={q.data} demo={demo} reload={q.reload} /> : <p className="set-hint">{t('sto.loading')}</p>}
      </Section>
    </div>
  );
}

function Body({ r, demo, reload }: { r: StorageReport; demo: boolean; reload: () => void }) {
  const days = useSettings().storage.toolDays;
  const [ask, setAsk] = useState<Ask | null>(null);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const [months, setMonths] = useState(12);
  const old = r.older.find((o) => o.months === months);
  const over = r.bytes >= r.warnBytes;

  const run = async (a: Ask) => {
    const res = demo ? null : await cleanStorage(await a.run());
    setAsk(null);
    setNote(demo ? { text: t('sto.demo') } : !res ? { text: t('sto.failed'), bad: true } : !res.ok ? { text: t('sto.changed'), bad: true } : { text: t('sto.done', { size: fmtBytes(res.freed) }) });
    reload();
  };
  const pickDays = (d: number) => {
    // Keeping more deletes nothing; keeping less does, so it is confirmed and applied at once.
    if (d >= days) return updateSettings({ storage: { toolDays: d } });
    setAsk({
      title: t('sto.events.ask', { days: d }), body: t('sto.events.askBody', { size: fmtBytes(r.tools.find((x) => x.days === d)?.frees ?? 0) }), ok: t('sto.delete'),
      run: async () => { updateSettings({ storage: { toolDays: d } }); await flushSettings(); return { action: 'events' }; },
    });
  };

  return (
    <>
      <p className={over ? 'sto-total is-over' : 'sto-total'}>
        <b className="mono">{fmtBytes(r.bytes)}</b> {t(over ? 'sto.over' : 'sto.under', { limit: fmtBytes(r.warnBytes) })}
      </p>
      <Row title={t('sto.history')} desc={r.history.from ? tp('sto.history.d', r.history.sessions, { count: fmtInt(r.history.sessions), date: fmtDate(r.history.from) }) : undefined}>
        <span className="mono sto-size">≈ {fmtBytes(r.history.bytes)}</span>
      </Row>
      <Row title={t('sto.older')} desc={old?.sessions ? tp('sto.older.d', old.sessions, { count: fmtInt(old.sessions), date: fmtDate(old.before), size: fmtBytes(old.frees) }) : t('sto.older.none')} id="sto-older">
        <span className="sto-act">
          <select className="set-select" value={months} aria-labelledby="sto-older" onChange={(e) => { setMonths(Number(e.target.value)); setNote(null); }}>
            {r.older.map((o) => <option key={o.months} value={o.months}>{periodText(o.months)}</option>)}
          </select>
          <button
            type="button" className="set-btn" disabled={!old?.sessions}
            onClick={() => old && setAsk({
              title: tp('sto.older.ask', old.sessions, { count: fmtInt(old.sessions) }),
              body: t('sto.older.askBody', { date: fmtDate(old.before), size: fmtBytes(old.frees) }), ok: t('sto.delete'),
              run: async () => ({ action: 'history', before: old.before, sessions: old.sessions }),
            })}
          >
            {t('sto.deleteDots')}
          </button>
        </span>
      </Row>
      <Row title={t('sto.events')} desc={t('sto.events.d', { rows: fmtInt(r.events.rows), size: fmtBytes(r.events.bytes) })} id="sto-events">
        <select className="set-select" value={days} aria-labelledby="sto-events" onChange={(e) => { setNote(null); pickDays(Number(e.target.value)); }}>
          {TOOL_DAYS.map((d) => <option key={d} value={d}>{tp('sto.days', d)}</option>)}
        </select>
      </Row>
      <Row title={t('sto.search')} desc={t('sto.search.d', { size: fmtBytes(r.search.bytes) })}>
        <button
          type="button" className="set-btn" disabled={!r.search.bytes}
          onClick={() => setAsk({ title: t('sto.search.ask'), body: t('sto.search.askBody'), ok: t('sto.delete'), run: async () => ({ action: 'search' }) })}
        >
          {t('sto.deleteDots')}
        </button>
      </Row>
      {note && <p className={note.bad ? 'sto-note is-bad' : 'sto-note'} role="status">{note.text}</p>}
      <p className="set-hint">{t('sto.hint')}</p>
      {ask && <ConfirmDialog title={ask.title} body={ask.body} ok={ask.ok} busyText={t('sto.busy')} onCancel={() => setAsk(null)} onConfirm={() => run(ask)} />}
    </>
  );
}
