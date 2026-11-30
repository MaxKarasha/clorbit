// The Skills page (route /analytics/attribution, kept for old links): Library, Map and Tokens views.
import { lazy, Suspense } from 'react';
import type { SkillsReport } from '@shared/api';
import { t, type MsgKey } from '../../i18n';
import { setQuery, useRoute } from '../../lib/router';
import { Loading, PageHeader, Segmented } from '../../components/ui';
import { Eyebrow, Guard, useRangeApi } from '../common';
import Library from './Library';
import './skills.css';

const Attribution = lazy(() => import('../Attribution'));

export type SkillsView = 'library' | 'tokens';
const VIEWS: SkillsView[] = ['library', 'tokens'];
const VIEW_LABEL: Record<SkillsView, MsgKey> = { library: 'sk.view.library', tokens: 'sk.view.tokens' };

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
        <Guard state={q}>{(d) => <Library report={d} onShowOnMap={showOnMap} />}</Guard>
      )}
    </>
  );
}
