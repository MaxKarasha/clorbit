// The Skills page (route /analytics/attribution, kept for old links): Library, Map and Tokens views.
import { lazy, Suspense } from 'react';
import type { SkillsReport } from '@shared/api';
import { t, type MsgKey } from '../../i18n';
import { setQuery, useRoute } from '../../lib/router';
import { Loading, PageHeader, Segmented } from '../../components/ui';
import { Eyebrow, Guard, useRangeApi } from '../common';
import Library from './Library';
import Orbit from './OrbitView';
import { LINK_MODES, type LinkMode } from './orbit';
import SkillMap, { type MapForm } from './SkillMap';
import SkillPanel from './SkillPanel';
import './skills.css';

const Attribution = lazy(() => import('../Attribution'));

export type SkillsView = 'library' | 'map' | 'tokens';
const VIEWS: SkillsView[] = ['library', 'map', 'tokens'];
const VIEW_LABEL: Record<SkillsView, MsgKey> = { library: 'sk.view.library', map: 'sk.view.map', tokens: 'sk.view.tokens' };
const LINK_LABEL: Record<LinkMode, MsgKey> = { ref: 'sk.map.ref', co: 'sk.map.co', both: 'sk.map.both' };

function MapView({ report }: { report: SkillsReport }) {
  const { query } = useRoute();
  const form: MapForm = query.get('map') === 'ring' ? 'ring' : 'const';
  const links: LinkMode = (LINK_MODES as string[]).includes(query.get('links') ?? '') ? (query.get('links') as LinkMode) : 'ref';
  const skill = query.get('skill');
  const focus = skill && report.skills.some((s) => s.id === skill) ? skill : null;
  const open = (id: string) => setQuery({ skill: id });
  return (
    <div className="skmapview">
      <div className="skmapview__bar">
        {focus ? (
          <button type="button" className="btn btn--sm" onClick={() => setQuery({ skill: null })}>{t('sk.map.back')}</button>
        ) : (
          <Segmented value={form} label={t('sk.map.form')} options={[{ id: 'const', label: t('sk.map.const') }, { id: 'ring', label: t('sk.map.ring') }]} onChange={(v) => setQuery({ map: v === 'const' ? null : v })} />
        )}
        <Segmented value={links} label={t('sk.map.links')} options={LINK_MODES.map((l) => ({ id: l, label: t(LINK_LABEL[l]) }))} onChange={(v) => setQuery({ links: v === 'ref' ? null : v })} />
      </div>
      {focus ? (
        <div className="skorbitview">
          <Orbit id={focus} report={report} links={links} onOpen={open} />
          <SkillPanel id={focus} report={report} onSelect={open} />
        </div>
      ) : (
        <SkillMap report={report} form={form} links={links} onOpen={open} />
      )}
    </div>
  );
}

export default function SkillsPage() {
  const { query } = useRoute();
  const view: SkillsView = (VIEWS as string[]).includes(query.get('view') ?? '') ? (query.get('view') as SkillsView) : 'library';
  const q = useRangeApi<SkillsReport>('/api/skills');
  const showOnMap = (id: string) => setQuery({ view: 'map', skill: id });
  return (
    <>
      <PageHeader
        eyebrow={<Eyebrow section={t('nav.attribution')} range={q.range} />}
        title={t('sk.title')}
        lede={t('sk.lede')}
        right={<Segmented value={view} label={t('sk.view')} options={VIEWS.map((v) => ({ id: v, label: t(VIEW_LABEL[v]) }))} onChange={(v) => setQuery({ view: v === 'library' ? null : v })} />}
      />
      {view === 'tokens' ? (
        <Suspense fallback={<Loading />}>
          <Attribution embedded />
        </Suspense>
      ) : (
        <Guard state={q}>{(d) => (view === 'map' ? <MapView report={d} /> : <Library report={d} onShowOnMap={showOnMap} />)}</Guard>
      )}
    </>
  );
}
