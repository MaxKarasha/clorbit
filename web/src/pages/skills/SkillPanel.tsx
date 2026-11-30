// One skill in detail: facts, what it uses and who uses it, its instructions and files, and the buttons that
// take you to the file. Shared by the Library and the map's orbit.
import { useEffect, useRef, useState } from 'react';
import type { SkillDetail, SkillFileText, SkillOpenResult, SkillsReport } from '@shared/api';
import { t, tp, type MsgKey } from '../../i18n';
import { useApi } from '../../lib/api';
import { useDemo } from '../../lib/demo';
import { fmtAgo, fmtInt } from '../../lib/format';
import { useRange } from '../../lib/router';
import { Chip, cx, ErrorState, Loading } from '../../components/ui';
import { rangeQs } from '../common';
import Markdown from './MarkdownView';
import { coOf, groupColors, openSkill, shortPath } from './model';

const KIND: Record<string, MsgKey> = { own: 'sk.kind.own', plugin: 'sk.kind.plugin', synced: 'sk.kind.synced', project: 'sk.kind.project' };

type Msg = { text: string; tone: 'ok' | 'err' } | null;

function useFlash(): [Msg, (m: Msg) => void] {
  const [msg, setMsg] = useState<Msg>(null);
  const timer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return [msg, (m) => {
    setMsg(m);
    window.clearTimeout(timer.current);
    if (m) timer.current = window.setTimeout(() => setMsg(null), 4000);
  }];
}

function resultMsg(r: SkillOpenResult, action: 'editor' | 'reveal'): Msg {
  if (!r.ok) return { text: t(`sk.err.${r.error ?? 'failed'}` as MsgKey), tone: 'err' };
  return action === 'editor' ? { text: t('sk.opened', { app: r.app ? t('sk.openedIn', { app: r.app }) : '' }), tone: 'ok' } : null;
}

/** Open in editor / reveal / copy path, with a short status line. */
function Actions({ id, dir, rel, onShowOnMap }: { id: string; dir: string; rel?: string; onShowOnMap?: () => void }) {
  const demo = useDemo();
  const [msg, flash] = useFlash();
  const mac = /Mac/i.test(navigator.platform || navigator.userAgent);
  const run = async (action: 'editor' | 'reveal') => {
    if (demo) return flash({ text: t('sk.demoOpen'), tone: 'ok' });
    flash(resultMsg(await openSkill(id, action, rel), action));
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${dir}/${rel ?? 'SKILL.md'}`);
      flash({ text: t('sk.copied'), tone: 'ok' });
    } catch {
      flash({ text: t('sk.err.failed'), tone: 'err' });
    }
  };
  return (
    <div className="skp__actions">
      <button type="button" className="btn btn--sm" onClick={() => run('editor')}>{rel && rel !== 'SKILL.md' ? t('sk.file.openThis') : t('sk.open')}</button>
      {!rel && <button type="button" className="btn btn--sm btn--ghost" onClick={() => run('reveal')}>{mac ? t('sk.reveal') : t('sk.revealOther')}</button>}
      {!rel && <button type="button" className="btn btn--sm btn--ghost" onClick={copy}>{t('sk.copy')}</button>}
      {!rel && onShowOnMap && <button type="button" className="btn btn--sm btn--ghost" onClick={onShowOnMap}>{t('sk.showMap')}</button>}
      {msg && <span className={cx('skp__msg', msg.tone === 'err' && 'is-err')} role="status">{msg.text}</span>}
    </div>
  );
}

function Rel({ title, hint, ids, report, onSelect, empty, co }: {
  title: string; hint: string; ids: { id: string; n?: number }[]; report: SkillsReport; onSelect(id: string): void; empty: string; co?: boolean;
}) {
  const colors = groupColors(report.skills.map((s) => s.source.group));
  return (
    <div className={cx('skp__rel', co && 'skp__rel--co')}>
      <div className="skp__relHead">
        <span className="skp__relTitle">{title}</span>
        <span className="skp__relHint">{hint}</span>
      </div>
      {ids.length ? (
        <div className="skp__chips">
          {ids.map(({ id, n }) => {
            const s = report.skills.find((x) => x.id === id);
            if (!s) return null;
            return (
              <button key={id} type="button" className="skchip" onClick={() => onSelect(id)} title={s.description} style={{ ['--g' as string]: colors.get(s.source.group) }}>
                <span className="skchip__dot" aria-hidden />
                {s.qualified}
                {n != null && <span className="skchip__n mono">{t('sk.rel.coN', { n })}</span>}
              </button>
            );
          })}
        </div>
      ) : (
        <span className="skp__empty">{empty}</span>
      )}
    </div>
  );
}

function Series({ series }: { series: SkillDetail['series'] }) {
  const range = useRange();
  const days: string[] = [];
  const d = new Date(`${range.from}T12:00:00`);
  const end = new Date(`${range.to}T12:00:00`).getTime();
  for (let i = 0; i < 400 && d.getTime() <= end; i++, d.setDate(d.getDate() + 1)) {
    days.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
  }
  const by = new Map(series.map((p) => [p.date, p.uses]));
  const max = Math.max(1, ...series.map((p) => p.uses));
  const w = 100 / Math.max(1, days.length);
  return (
    <svg className="skp__series" viewBox="0 0 100 24" preserveAspectRatio="none" role="img" aria-label={t('sk.series')}>
      {days.map((day, i) => {
        const v = by.get(day) ?? 0;
        const h = v ? 3 + (v / max) * 21 : 1;
        return <rect key={day} x={i * w + w * 0.15} y={24 - h} width={w * 0.7} height={h} rx={0.6} className={v ? 'is-on' : undefined}><title>{`${day}: ${v}`}</title></rect>;
      })}
    </svg>
  );
}

function Files({ d }: { d: SkillDetail }) {
  const [rel, setRel] = useState<string | null>(null);
  const f = useApi<SkillFileText>(rel ? `/api/skills/${encodeURIComponent(d.id)}/file?rel=${encodeURIComponent(rel)}` : null);
  return (
    <div className="skp__files">
      <ul className="skfiles">
        {d.files.map((x) => {
          const i = x.rel.lastIndexOf('/');
          return (
            <li key={x.rel}>
              <button type="button" className={cx('skfiles__item', rel === x.rel && 'is-active')} onClick={() => setRel(rel === x.rel ? null : x.rel)} aria-expanded={rel === x.rel}>
                <span className="mono">{i >= 0 && <span className="skfiles__dir">{x.rel.slice(0, i + 1)}</span>}{x.rel.slice(i + 1)}</span>
                <span className="skfiles__size mono">{x.bytes >= 1024 ? `${(x.bytes / 1024).toFixed(1)} KB` : `${x.bytes} B`}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {rel && (
        <div className="skview">
          <div className="skview__head">
            <span className="mono">{rel}</span>
            <Actions id={d.id} dir={d.dir} rel={rel} />
          </div>
          {f.loading || !f.data ? (
            f.error ? <ErrorState message={f.error} onRetry={f.reload} /> : <div className="skp__empty">{t('sk.file.loading')}</div>
          ) : f.data.binary ? (
            <div className="skp__empty">{t('sk.file.binary')}</div>
          ) : rel.endsWith('.md') ? (
            <Markdown text={f.data.text ?? ''} />
          ) : (
            <pre className="md__code"><code>{f.data.text}</code></pre>
          )}
          {f.data?.truncated && <div className="skp__note">{t('sk.truncated')}</div>}
        </div>
      )}
    </div>
  );
}

export default function SkillPanel({ id, report, onSelect, onShowOnMap }: { id: string; report: SkillsReport; onSelect(id: string): void; onShowOnMap?: (id: string) => void }) {
  const range = useRange();
  const q = useApi<SkillDetail>(`/api/skills/${encodeURIComponent(id)}?${rangeQs(range)}`);
  const [tab, setTab] = useState<'instructions' | 'files'>('instructions');
  useEffect(() => setTab('instructions'), [id]);
  if (q.loading && !q.data) return <div className="skp glass"><Loading rows={5} /></div>;
  if (q.error && !q.data) return <div className="skp glass"><ErrorState message={q.error} onRetry={q.reload} /></div>;
  const d = q.data;
  if (!d || d.id !== id) return <div className="skp glass"><Loading rows={5} /></div>;
  const color = groupColors(report.skills.map((s) => s.source.group)).get(d.source.group);
  const co = coOf(report, id);
  const kb = (d.bodyBytes / 1024).toFixed(1);
  const fm = Object.entries(d.frontmatter).filter(([k]) => k !== 'name' && k !== 'description');
  return (
    <article className="skp glass" style={{ ['--g' as string]: color }} aria-labelledby="skp-title">
      <header className="skp__head">
        <div className="skp__titleRow">
          <h2 id="skp-title" className="skp__title">{d.name}</h2>
          <Chip>{t(KIND[d.source.kind])}{d.source.kind !== 'own' ? ` · ${d.source.label}` : ''}</Chip>
          {d.source.enabled === false && <span title={t('sk.disabledTitle')}><Chip tone="muted">{t('sk.disabled')}</Chip></span>}
        </div>
        {d.qualified !== d.name && <div className="skp__qualified mono">{d.qualified}</div>}
        {d.description && <p className="skp__desc">{d.description}</p>}
        <div className="skp__path mono" title={d.dir}>{shortPath(d.dir)}/SKILL.md</div>
        <Actions id={d.id} dir={d.dir} onShowOnMap={onShowOnMap ? () => onShowOnMap(id) : undefined} />
      </header>

      <dl className="skp__facts">
        <div><dt>{t('sk.f.uses')}</dt><dd className="mono">{fmtInt(d.uses)}</dd></div>
        <div><dt>{t('sk.f.sessions')}</dt><dd className="mono">{fmtInt(d.sessions)}</dd></div>
        <div><dt>{t('sk.f.last')}</dt><dd>{d.lastUsed ? fmtAgo(d.lastUsed) : <span className="muted">{t('sk.never')}</span>}</dd></div>
        <div><dt>{t('sk.f.size')}</dt><dd className="mono">{t('sk.f.sizeVal', { kb, tok: fmtInt(d.tokensApprox) })}</dd></div>
        {d.copies && (
          <div className="skp__wide">
            <dt>{t('sk.f.copies')}</dt>
            <dd title={d.copies.map((c) => shortPath(c.dir)).join('\n')}>
              {t('sk.f.copiesVal', { copies: tp('sk.copies', d.copies.length), repo: d.source.label })}
              {(d.variants ?? 1) > 1 ? t('sk.f.variantsVal', { versions: tp('sk.variants', d.variants!) }) : ''}
            </dd>
          </div>
        )}
        {d.source.installs && d.source.installs.length > 0 && (
          <div className="skp__wide">
            <dt>{t('sk.f.installs')}</dt>
            <dd>{d.source.installs.map((i) => (i.projectPath ? t('sk.f.installProject', { p: shortPath(i.projectPath) }) : t('sk.f.installUser'))).join(', ')}</dd>
          </div>
        )}
        {d.duplicateOf && (
          <div className="skp__wide">
            <dt>{t('sk.f.dups')}</dt>
            <dd className="skp__links">
              {d.duplicateOf.map((x) => {
                const o = report.skills.find((s) => s.id === x);
                return o ? <button key={x} type="button" className="linkbtn" onClick={() => onSelect(x)}>{o.qualified} · {t(KIND[o.source.kind])}</button> : null;
              })}
            </dd>
          </div>
        )}
      </dl>
      {d.series.length > 0 && <Series series={d.series} />}

      <div className="skp__rels">
        <Rel title={t('sk.rel.usedBy')} hint={t('sk.rel.usedByHint')} ids={d.refsIn.map((x) => ({ id: x }))} report={report} onSelect={onSelect} empty={t('sk.rel.nobody')} />
        <Rel title={t('sk.rel.uses')} hint={t('sk.rel.usesHint')} ids={d.refsOut.map((x) => ({ id: x }))} report={report} onSelect={onSelect} empty={t('sk.rel.none')} />
        <Rel title={t('sk.rel.co')} hint={t('sk.rel.coHint')} ids={co} report={report} onSelect={onSelect} empty={t('sk.rel.none')} co />
        {d.unresolvedRefs && <div className="skp__note">{t('sk.rel.unresolved', { names: d.unresolvedRefs.join(', ') })}</div>}
      </div>

      <div className="skp__tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'instructions'} className={cx('skp__tab', tab === 'instructions' && 'is-active')} onClick={() => setTab('instructions')}>{t('sk.tab.instructions')}</button>
        <button type="button" role="tab" aria-selected={tab === 'files'} className={cx('skp__tab', tab === 'files' && 'is-active')} onClick={() => setTab('files')}>{t('sk.tab.files', { n: d.files.length })}</button>
      </div>
      {tab === 'instructions' ? (
        <div className="skp__body" role="tabpanel">
          {fm.length > 0 && (
            <table className="skp__fm" aria-label={t('sk.fm')}>
              <tbody>{fm.map(([k, v]) => <tr key={k}><th className="mono">{k}</th><td>{v}</td></tr>)}</tbody>
            </table>
          )}
          <Markdown text={d.body} />
          {d.truncated && <div className="skp__note">{t('sk.truncated')}</div>}
        </div>
      ) : (
        <div className="skp__body" role="tabpanel"><Files d={d} /></div>
      )}
    </article>
  );
}
