// Processes started by Claude Code sessions (what `cdp procs` shows in a terminal). Clorbit only lists them:
// a process stops only when the user presses Stop and confirms it in the dialog.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ProcGroup, ProcsReport, ProcState, ProcStopResult } from '@shared/api';
import { t, tp, withLang, type MsgKey } from '../i18n';
import { useApi } from '../lib/api';
import { useDemo } from '../lib/demo';
import { fmtDuration, fmtInt } from '../lib/format';
import { href } from '../lib/router';
import { cx, Empty, PageHeader, Panel, Segmented } from '../components/ui';
import { Guard } from './common';

const REFRESH_MS = 5000;

const STATE_KEY: Record<ProcState, MsgKey> = {
  active: 'procs.state.active',
  detached: 'procs.state.detached',
  closed: 'procs.state.closed',
  unknown: 'procs.state.unknown',
};
const orphaned = (g: ProcGroup) => g.state === 'closed' || g.state === 'unknown';

export async function stopProcess(g: Pick<ProcGroup, 'pid' | 'start' | 'pids'>): Promise<ProcStopResult | null> {
  try {
    const r = await fetch(withLang('/api/procs/stop'), {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ pid: g.pid, start: g.start, pids: g.pids }),
    });
    if (!(r.headers.get('content-type') ?? '').includes('json')) return null;
    return (await r.json()) as ProcStopResult;
  } catch {
    return null;
  }
}

function stopMessage(g: ProcGroup, r: ProcStopResult | null): { text: string; tone: 'ok' | 'err' } {
  if (!r || (!r.ok && !r.error)) return { text: t('procs.err.request'), tone: 'err' };
  if (r.ok) return { text: t('procs.done', { label: short(g.label, 48), n: tp('procs.n', r.stopped, { n: r.stopped }) }), tone: 'ok' };
  switch (r.error) {
    case 'gone': return { text: t('procs.err.gone'), tone: 'err' };
    case 'not-listed': return { text: t('procs.err.notListed'), tone: 'err' };
    case 'unsupported': return { text: t('procs.unsupported'), tone: 'err' };
    default: return { text: t('procs.err.failed', { pids: r.survivors.join(', ') }), tone: 'err' };
  }
}

const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export default function Processes() {
  const q = useApi<ProcsReport>('/api/procs');
  const reload = useRef(q.reload);
  reload.current = q.reload;
  useEffect(() => {
    const id = window.setInterval(() => { if (!document.hidden) reload.current(); }, REFRESH_MS);
    return () => window.clearInterval(id);
  }, []);
  return (
    <>
      <PageHeader eyebrow={<span>{t('nav.processes')}</span>} title={t('procs.title')} lede={t('procs.lede')} />
      <Guard state={q} label={t('procs.loading')}>
        {(d) => <Body report={d} onChanged={q.reload} />}
      </Guard>
    </>
  );
}

function Body({ report, onChanged }: { report: ProcsReport; onChanged: () => void }) {
  const demo = useDemo();
  const [filter, setFilter] = useState<'all' | 'orphaned'>('all');
  const [open, setOpen] = useState<number | null>(null);
  const [confirm, setConfirm] = useState<ProcGroup | null>(null);
  const [msg, setMsg] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null);
  // Demo mode stops nothing: stopped rows are only hidden here.
  const [hidden, setHidden] = useState<Set<number>>(new Set());
  const groups = useMemo(() => report.groups.filter((g) => !hidden.has(g.pid)), [report, hidden]);
  const rows = filter === 'orphaned' ? groups.filter(orphaned) : groups;
  const nOrphaned = groups.filter(orphaned).length;
  const now = Date.now();

  if (!report.supported) return <Panel><Empty title={t('procs.emptyTitle')}>{t('procs.unsupported')}</Empty></Panel>;

  const doStop = async (g: ProcGroup) => {
    if (demo) {
      setHidden((h) => new Set(h).add(g.pid));
      setMsg({ text: t('procs.demo'), tone: 'ok' });
      return;
    }
    const r = await stopProcess(g);
    setMsg(stopMessage(g, r));
    onChanged();
  };

  return (
    <Panel flush>
      <div className="toolbar">
        <Segmented
          label={t('procs.filter.label')}
          value={filter}
          onChange={setFilter}
          options={[{ id: 'all', label: t('procs.filter.all') }, { id: 'orphaned', label: t('procs.filter.orphaned') }]}
        />
        <div className="toolbar__sum">
          <span className="mono">{fmtInt(groups.length)}</span> {tp('procs.count', groups.length)}
          {nOrphaned > 0 && <> · <span className="procs-orphans">{t('procs.orphanedNote', { n: fmtInt(nOrphaned) })}</span></>}
        </div>
      </div>
      {msg && (
        <div className={cx('procs-msg', `procs-msg--${msg.tone}`)} role="status">
          {msg.text}
          <button type="button" className="procs-msg__x" onClick={() => setMsg(null)} aria-label={t('procs.confirm.cancel')}>×</button>
        </div>
      )}
      {rows.length === 0 ? (
        <Empty title={t('procs.emptyTitle')}>{t('procs.emptyText')}</Empty>
      ) : (
        <div className="table-wrap">
          <table className="table procs">
            <thead>
              <tr>
                <th>{t('procs.col.what')}</th>
                <th>{t('procs.col.where')}</th>
                <th>{t('procs.col.session')}</th>
                <th>{t('procs.col.ports')}</th>
                <th className="ta-r">{t('procs.col.age')}</th>
                <th className="ta-r">{t('procs.col.mem')}</th>
                <th className="ta-r">{t('procs.col.cpu')}</th>
                <th aria-label={t('procs.stop')} />
              </tr>
            </thead>
            <tbody>
              {rows.map((g) => (
                <Row key={g.pid} g={g} now={now} open={open === g.pid} onToggle={() => setOpen(open === g.pid ? null : g.pid)} onStop={() => setConfirm(g)} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {confirm && <ConfirmStop g={confirm} onCancel={() => setConfirm(null)} onConfirm={async () => { await doStop(confirm); setConfirm(null); }} />}
    </Panel>
  );
}

function Row({ g, now, open, onToggle, onStop }: { g: ProcGroup; now: number; open: boolean; onToggle: () => void; onStop: () => void }) {
  return (
    <>
      <tr className={cx('procs-row', orphaned(g) && 'is-orphan', open && 'is-open')} onClick={onToggle}>
        <td>
          <div className="procs-what">{g.what}</div>
          <div className="procs-label mono" title={g.label}>{short(g.label, 90)}</div>
        </td>
        <td className="mono procs-where" title={g.cwd ?? undefined}>{g.where}</td>
        <td>
          <span className={cx('procs-state', `procs-state--${g.state}`)}>{t(STATE_KEY[g.state])}</span>
          {g.session && g.session.id && (
            <a className="procs-session" href={href(`/session/${encodeURIComponent(g.session.id)}`)} onClick={(e) => e.stopPropagation()}>
              {short(g.session.title ?? g.session.id.slice(0, 8), 40)}
            </a>
          )}
        </td>
        <td>
          {g.ports.map((p) => (
            <a key={p} className="procs-port mono" href={`http://localhost:${p}`} target="_blank" rel="noreferrer" title={t('procs.openPort', { port: p })} onClick={(e) => e.stopPropagation()}>
              :{p}
            </a>
          ))}
        </td>
        <td className="ta-r mono">{fmtDuration(Math.max(0, now - g.start))}</td>
        <td className="ta-r mono">{g.rssMb >= 1024 ? `${(g.rssMb / 1024).toFixed(1)} GB` : `${Math.round(g.rssMb)} MB`}</td>
        <td className="ta-r mono">{g.cpu.toFixed(1)}%</td>
        <td className="ta-r">
          <button type="button" className="btn btn--danger btn--sm" title={t('procs.stopTitle')} onClick={(e) => { e.stopPropagation(); onStop(); }}>
            {t('procs.stop')}
          </button>
        </td>
      </tr>
      {open && (
        <tr className="procs-detail">
          <td colSpan={8}>
            <dl>
              <dt>{t('procs.tree')}</dt>
              <dd className="mono">
                {g.tree.map((n, i) => (
                  <span key={n.pid}>
                    {i > 0 && (n.depth > g.tree[i - 1].depth ? ' → ' : ' · ')}
                    {n.name} <span className="procs-pid">{n.pid}</span>
                  </span>
                ))}
              </dd>
              <dt>{t('procs.command')}</dt>
              <dd className="mono procs-cmd">{g.mainCommand}</dd>
              {g.cwd && (
                <>
                  <dt>{t('procs.cwd')}</dt>
                  <dd className="mono">{g.cwd}</dd>
                </>
              )}
            </dl>
          </td>
        </tr>
      )}
    </>
  );
}

function ConfirmStop({ g, onCancel, onConfirm }: { g: ProcGroup; onCancel: () => void; onConfirm: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // Focus lands on Cancel: Enter right after the click must not stop anything.
    cancelRef.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onCancel(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [busy, onCancel]);
  const n = g.pids.length;
  return (
    <div className="confirm-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onCancel(); }}>
      <div className="confirm glass" role="alertdialog" aria-modal="true" aria-labelledby="procs-confirm-title" aria-describedby="procs-confirm-body">
        <h2 id="procs-confirm-title">{t('procs.confirm.title', { label: short(g.label, 60) })}</h2>
        <p id="procs-confirm-body">{t('procs.confirm.body', { n: tp('procs.n', n, { n }) })}</p>
        <ul className="confirm__facts">
          <li><span>{t('procs.col.what')}</span> {g.what}</li>
          <li><span>{t('procs.col.where')}</span> <code>{g.where}</code></li>
          {g.ports.length > 0 && <li><span>{t('procs.col.ports')}</span> <code>{g.ports.map((p) => `:${p}`).join(' ')}</code></li>}
          {g.session && <li><span>{t('procs.col.session')}</span> {g.session.title ?? g.session.id.slice(0, 8)} · {t(STATE_KEY[g.state])}</li>}
          <li><span>PID</span> <code>{g.pids.join(', ')}</code></li>
        </ul>
        <div className="confirm__actions">
          <button ref={cancelRef} type="button" className="btn" onClick={onCancel} disabled={busy}>{t('procs.confirm.cancel')}</button>
          <button
            type="button"
            className="btn btn--danger"
            disabled={busy}
            onClick={async () => { setBusy(true); await onConfirm(); }}
          >
            {busy ? t('procs.confirm.busy') : t('procs.confirm.ok')}
          </button>
        </div>
      </div>
    </div>
  );
}
