// ⌘K: one box over everything — pages, sessions (title, project, id), skills and what was said in conversations.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { SearchReport, SearchTextReport } from '@shared/api';
import { resumeCommand } from '@shared/resume';
import { NAV } from '../components/Layout';
import { cx } from '../components/ui';
import { t, tp, type MsgKey } from '../i18n';
import { openInbox } from '../inbox/store';
import { apiGet } from '../lib/api';
import { copyText } from '../lib/clipboard';
import { fmtAgo, fmtInt } from '../lib/format';
import { navigate } from '../lib/router';
import { buildGroups, snippetParts, type Group, type Item } from './model';
import { closePalette, isMac } from './open';
import './palette.css';

const GROUP: Record<Group['id'], MsgKey> = { pages: 'cmdk.pages', recent: 'cmdk.recent', sessions: 'cmdk.sessions', skills: 'cmdk.skills', text: 'cmdk.text' };
const DEBOUNCE_MS = 130;
/** While the index is being built, the results are asked for again this often. */
const INDEXING_MS = 1000;

export default function CommandPalette() {
  const [q, setQ] = useState('');
  const [meta, setMeta] = useState<SearchReport | null>(null);
  const [text, setText] = useState<SearchTextReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const words = q.trim();

  useEffect(() => { input.current?.focus(); }, []);

  useEffect(() => {
    const ac = new AbortController();
    let timer = 0;
    const qs = encodeURIComponent(words);
    const searchText = async () => {
      const { data } = await apiGet<SearchTextReport>(`/api/search/text?q=${qs}`, ac.signal);
      if (ac.signal.aborted) return;
      setText(data);
      setBusy(false);
      if (data.indexing) timer = window.setTimeout(() => void searchText().catch(fail), INDEXING_MS);
    };
    const fail = () => { if (!ac.signal.aborted) { setBusy(false); setFailed(true); } };
    timer = window.setTimeout(() => {
      setFailed(false);
      apiGet<SearchReport>(`/api/search?q=${qs}`, ac.signal).then(({ data }) => { if (!ac.signal.aborted) setMeta(data); }).catch(fail);
      if (words.length >= 2) { setBusy(true); void searchText().catch(fail); } else { setText(null); setBusy(false); }
    }, words ? DEBOUNCE_MS : 0);
    return () => { ac.abort(); window.clearTimeout(timer); };
  }, [words]);

  const pages = useMemo(() => [{ label: t('nav.galaxy'), path: '/' }, ...NAV.map((n) => ({ label: t(n.labelKey), path: n.path }))], []);
  const groups = buildGroups(q, pages, t('ibx.title'), meta, text);
  const items = groups.flatMap((g) => g.items);
  const current = items.find((i) => i.id === active) ?? items[0] ?? null;

  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [current?.id]);

  const open = (i: Item) => {
    closePalette(false);
    if (i.kind === 'queue') openInbox();
    else if (i.kind === 'page') navigate(i.path);
    else if (i.kind === 'skill') navigate('/analytics/attribution', { skill: i.skill });
    else navigate(`/session/${encodeURIComponent(i.s.sessionId)}`);
  };
  const resume = async (i: Item | null) => {
    if (i?.kind !== 'session' || !i.s.resumable) return;
    await copyText(resumeCommand(i.s.cwd, i.s.sessionId));
    setCopied(i.id);
    input.current?.focus();
  };

  // Capture: the galaxy and the settings also listen to Esc and must not get this one.
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    const at = current ? items.indexOf(current) : -1;
    if (e.key === 'Escape') closePalette();
    else if (e.key === 'ArrowDown' && items.length) setActive(items[(at + 1) % items.length].id);
    else if (e.key === 'ArrowUp' && items.length) setActive(items[(at - 1 + items.length) % items.length].id);
    else if (e.key === 'Enter' && !e.isComposing && document.activeElement === input.current) {
      if (isMac ? e.metaKey : e.ctrlKey) void resume(current);
      else if (current) open(current);
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener('keydown', on, true);
    return () => window.removeEventListener('keydown', on, true);
  }, []);

  const indexing = text?.indexing;
  const status = failed ? t('cmdk.failed')
    : indexing ? t('cmdk.indexing', { done: fmtInt(indexing.done), total: fmtInt(indexing.total) })
      : busy ? t('cmdk.searching')
        : !items.length && words ? t('cmdk.none') : '';

  return (
    <div className="cmdk-layer" onMouseDown={(e) => { if (e.target === e.currentTarget) closePalette(); }}>
      <div className="cmdk" role="dialog" aria-modal="true" aria-label={t('cmdk.open')}>
        <input
          ref={input} className="cmdk__input" value={q} placeholder={t('cmdk.placeholder')} spellCheck={false} autoComplete="off"
          role="combobox" aria-expanded aria-controls="cmdk-list" aria-label={t('cmdk.placeholder')} aria-activedescendant={current ? `cmdk-${current.id}` : undefined}
          onChange={(e) => { setQ(e.target.value); setActive(null); setCopied(null); }}
        />
        <div className="cmdk__list" id="cmdk-list" role="listbox" aria-label={t('cmdk.results')} ref={list}>
          {groups.map((g) => (
            <div key={g.id} role="group" aria-label={t(GROUP[g.id])}>
              <div className="cmdk__group" aria-hidden>{t(GROUP[g.id])}</div>
              {g.items.map((i) => (
                <div
                  key={i.id} id={`cmdk-${i.id}`} role="option" aria-selected={i === current} className={cx('cmdk__item', i === current && 'is-active')}
                  onMouseMove={() => { if (i !== current) setActive(i.id); }} onClick={() => open(i)}
                >
                  <Row i={i} />
                  {i.kind === 'session' && i.s.resumable && (
                    <button type="button" tabIndex={-1} className="cmdk__resume" title={resumeCommand(i.s.cwd, i.s.sessionId)} onClick={(e) => { e.stopPropagation(); void resume(i); }}>
                      {copied === i.id ? `✓ ${t('cmdk.copied')}` : t('cmdk.resume')}
                    </button>
                  )}
                </div>
              ))}
            </div>
          ))}
          <div className="cmdk__status" role="status">{status}</div>
        </div>
        <div className="cmdk__foot" aria-hidden>
          <span><kbd>↑↓</kbd> {t('cmdk.k.move')}</span>
          <span><kbd>↵</kbd> {t('cmdk.k.open')}</span>
          <span><kbd>{isMac ? '⌘↵' : 'Ctrl ↵'}</kbd> {t('cmdk.k.resume')}</span>
          <span><kbd>Esc</kbd> {t('cmdk.k.close')}</span>
        </div>
      </div>
    </div>
  );
}

function Row({ i }: { i: Item }) {
  if (i.kind === 'page' || i.kind === 'queue') return <span className="cmdk__main"><b>{i.label}</b></span>;
  if (i.kind === 'skill') return <span className="cmdk__main"><b className="mono">{i.label}</b><small>{i.group}</small></span>;
  return (
    <span className="cmdk__main">
      <b>{i.s.title ?? t('sessions.untitled')}</b>
      {i.snippet && <span className="cmdk__snip">{snippetParts(i.snippet).map((p, n) => (n % 2 ? <mark key={n}>{p}</mark> : p))}</span>}
      <small>{i.s.project} · {fmtAgo(i.ts)}{i.count && i.count > 1 ? ` · ${tp('cmdk.matches', i.count)}` : ''}</small>
    </span>
  );
}
