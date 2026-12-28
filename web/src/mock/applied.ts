// Demo data of "Did it help?": two invented marks from last month, and whatever the visitor marks in the demo.
import type { AppliedMetric, AppliedRecommendation, AppliedResult } from '@shared/api';
import { t } from '../i18n';

const DAY = 86_400_000;
const METRIC: [RegExp, AppliedMetric, number][] = [[/^agent-model/, 'topModel', 0.92], [/^(idle|low)/, 'rebuilds', 880_000], [/^(auto|context)/, 'compactions', 4.2], [/^big-(out|res)/, 'bigResults', 310_000], [/^repeated/, 'rereads', 6.4], [/^failing/, 'errors', 0.11]];

/** The visitor's own marks: the page passes them on, so this module needs no settings store. */
let marks: AppliedRecommendation[] = [];
export const setDemoMarks = (m: AppliedRecommendation[]) => { marks = m; };

export function mockApplied(): AppliedResult[] {
  const now = Date.now();
  return [
    ...marks.map((a): AppliedResult => {
      const m = METRIC.find(([re]) => re.test(a.id));
      const daily = !!m && m[1] !== 'rereads';
      return { id: a.id, title: a.title, at: a.at, metric: m?.[1] ?? 'startup', status: 'collecting', before: m?.[2] ?? 42_300, after: null, have: 0, need: daily ? 3 : 5 };
    }),
    { id: 'demo:startup', title: t('mock.applied.1'), at: now - 12 * DAY, metric: 'startup', status: 'better', before: 48_900, after: 39_600, have: 64, need: 5 },
    { id: 'demo:rebuilds', title: t('mock.applied.2'), at: now - 9 * DAY, metric: 'rebuilds', status: 'same', before: 640_000, after: 655_000, have: 8, need: 3 },
  ];
}
