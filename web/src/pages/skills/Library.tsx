// Library: every skill in a searchable list on the left, the chosen one in detail on the right.
import { useEffect, useMemo, useRef } from 'react';
import type { SkillRow, SkillsReport } from '@shared/api';
import { t, tp, type MsgKey } from '../../i18n';
import { fmtAgo, fmtInt } from '../../lib/format';
import { replaceQuery, setQuery, useRoute } from '../../lib/router';
import { Chip, cx, Empty } from '../../components/ui';
import SkillPanel from './SkillPanel';
import { filterSkills, groupColors, SORT_KEYS, SRC_FILTERS, type SortKey, type SrcFilter } from './model';

const SRC_LABEL: Record<SrcFilter, MsgKey> = { all: 'sk.src.all', own: 'sk.src.own', plugins: 'sk.src.plugins', projects: 'sk.src.projects' };
const SORT_LABEL: Record<SortKey, MsgKey> = { uses: 'sk.sort.uses', name: 'sk.sort.name', last: 'sk.sort.last', size: 'sk.sort.size' };

function Row({ s, color, active }: { s: SkillRow; color: string; active: boolean }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  return (
    <li>
      <button
        ref={ref}
        type="button"
        className={cx('skrow', active && 'is-active', s.uses === 0 && 'is-quiet', s.source.enabled === false && 'is-off')}
        style={{ ['--g' as string]: color }}
        onClick={() => setQuery({ skill: s.id })}
        aria-current={active ? 'true' : undefined}
      >
        <span className="skrow__dot" aria-hidden />
        <span className="skrow__main">
          <span className="skrow__name">{s.name}</span>
          <span className="skrow__sub">
            {s.source.kind === 'own' ? t('sk.kind.own') : s.source.label}
            {s.lastUsed ? ` · ${fmtAgo(s.lastUsed)}` : ` · ${t('sk.never')}`}
          </span>
        </span>
        <span className="skrow__tags">
          {s.source.enabled === false && <Chip tone="muted">{t('sk.disabled')}</Chip>}
          {s.copies && <Chip>{tp('sk.copies', s.copies.length)}</Chip>}
          {s.duplicateOf && <span title={s.duplicateOf.join('\n')}><Chip tone="muted">{t('sk.dup')}</Chip></span>}
          {s.refsIn.length > 0 && <span className="skrow__in mono" title={t('sk.rel.usedBy')}>←{s.refsIn.length}</span>}
        </span>
        <span className="skrow__uses mono">{s.uses ? fmtInt(s.uses) : '—'}</span>
      </button>
    </li>
  );
}

export default function Library({ report, onShowOnMap }: { report: SkillsReport; onShowOnMap(id: string): void }) {
  const { query } = useRoute();
  const src = (SRC_FILTERS as string[]).includes(query.get('src') ?? '') ? (query.get('src') as SrcFilter) : 'all';
  const sort = (SORT_KEYS as string[]).includes(query.get('sort') ?? '') ? (query.get('sort') as SortKey) : 'uses';
  const q = query.get('q') ?? '';
  const selected = query.get('skill');
  const colors = useMemo(() => groupColors(report.skills.map((s) => s.source.group)), [report]);
  const list = useMemo(() => filterSkills(report.skills, src, q, sort), [report, src, q, sort]);
  const counts = useMemo(() => Object.fromEntries(SRC_FILTERS.map((f) => [f, filterSkills(report.skills, f, '', 'name').length])) as Record<SrcFilter, number>, [report]);
  const unattributed = Object.entries(report.unattributedRuns);
  const current = selected && report.skills.some((s) => s.id === selected) ? selected : null;

  if (!report.skills.length) return <Empty title={t('sk.empty.title')}>{t('sk.empty.text')}</Empty>;
  return (
    <div className="sklib">
      <aside className="sklib__side glass" aria-label={t('sk.view.library')}>
        <div className="sklib__tools">
          <label className="search">
            <svg viewBox="0 0 20 20" aria-hidden>
              <circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
              <path d="M13 13l4 4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
            <input value={q} onChange={(e) => replaceQuery({ q: e.target.value || null })} placeholder={t('sk.searchPh')} aria-label={t('sk.search')} />
          </label>
          <div className="sklib__filters" role="radiogroup" aria-label={t('sk.src')}>
            {SRC_FILTERS.map((f) => (
              <button key={f} type="button" role="radio" aria-checked={src === f} className={cx('chip chip--filter', src === f && 'is-active')} onClick={() => setQuery({ src: f === 'all' ? null : f })}>
                {t(SRC_LABEL[f])} <span className="mono muted">{counts[f]}</span>
              </button>
            ))}
          </div>
          <label className="select sklib__sort">
            <span className="sr-only">{t('sk.sort')}</span>
            <select value={sort} onChange={(e) => setQuery({ sort: e.target.value === 'uses' ? null : e.target.value })} aria-label={t('sk.sort')}>
              {SORT_KEYS.map((k) => <option key={k} value={k}>{t(SORT_LABEL[k])}</option>)}
            </select>
          </label>
        </div>
        <div className="sklib__count">{tp('sk.count', list.length)}</div>
        {list.length ? (
          <ul className="sklib__list">
            {list.map((s) => <Row key={s.id} s={s} color={colors.get(s.source.group)!} active={s.id === current} />)}
          </ul>
        ) : (
          <div className="skp__empty sklib__none">{t('sk.none')}</div>
        )}
        {unattributed.length > 0 && (
          <div className="skp__note">
            {t('sk.unattributed', { uses: tp('sk.uses', unattributed.reduce((n, [, v]) => n + v, 0)), names: unattributed.map(([k]) => k).join(', ') })}
          </div>
        )}
      </aside>
      <div className="sklib__main">
        {current ? (
          <SkillPanel id={current} report={report} onSelect={(id) => setQuery({ skill: id })} onShowOnMap={onShowOnMap} />
        ) : (
          <div className="skp glass skp--pick">{t('sk.pick')}</div>
        )}
      </div>
    </div>
  );
}
