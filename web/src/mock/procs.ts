// Demo processes (GET /api/procs in demo mode): what sessions of the demo projects left running.
import type { ProcGroup, ProcsReport } from '@shared/api';
import { getLang } from '../i18n';

const MIN = 60_000;

export function mockProcs(now = Date.now()): ProcsReport {
  const uk = getLang() === 'uk';
  const g = (o: Partial<ProcGroup> & Pick<ProcGroup, 'pid' | 'label' | 'what' | 'where' | 'state'>, ageMin: number, names: string[]): ProcGroup => ({
    start: now - ageMin * MIN, mainCommand: o.label, cwd: `/home/dev/code/${o.where.split(/[/ ]/)[0]}`, project: o.where.split(/[/ ]/)[0],
    session: null, ports: [], rssMb: 80, cpu: 0.2,
    tree: names.map((name, i) => ({ pid: o.pid + i, name, depth: i })), pids: names.map((_, i) => o.pid + i), ...o,
  });
  return {
    scannedAt: now,
    supported: true,
    groups: [
      g({ pid: 48120, label: 'pnpm dev', what: 'Node.js · next dev (run dev)', where: 'docs-site', state: 'closed', ports: [3000], rssMb: 612, cpu: 1.4,
        mainCommand: 'node /home/dev/code/docs-site/node_modules/.bin/next dev', session: { id: 'demo-docs-closed', title: uk ? 'Переписати розділ REST API' : 'Rewrite the REST API section', project: 'docs-site' } }, 190, ['zsh', 'pnpm', 'node (next dev)']),
      g({ pid: 47302, label: 'while [ ! -f report.parquet ]; do sleep 5; done', what: uk ? 'shell · чекає на report.parquet' : 'shell · waits for report.parquet', where: 'data-pipeline/out', state: 'unknown', rssMb: 3, cpu: 0 }, 75, ['zsh', 'sleep']),
      g({ pid: 51877, label: 'npm run dev', what: 'Node.js · vite (run dev)', where: 'aurora-web', state: 'active', ports: [5173], rssMb: 248, cpu: 3.1,
        mainCommand: 'node /home/dev/code/aurora-web/node_modules/.bin/vite', session: { id: 'demo-aurora', title: uk ? 'Серверні компоненти' : 'Server components', project: 'aurora-web' } }, 42, ['zsh', 'npm', 'node (vite)']),
      g({ pid: 52040, label: 'uvicorn app.main:app --reload --port 8080', what: 'Python · uvicorn', where: 'billing-service ⑂ agent-a3f9', state: 'active', ports: [8080], rssMb: 131, cpu: 0.6,
        session: { id: 'demo-billing', title: uk ? 'Ліміт вебхуків' : 'Webhook rate limit', project: 'billing-service' } }, 18, ['zsh', 'uvicorn', 'python3.12']),
      g({ pid: 53311, label: 'pnpm test --watch', what: 'Node.js · vitest', where: 'mobile-api', state: 'detached', rssMb: 190, cpu: 0.4,
        session: { id: 'demo-mobile', title: uk ? 'Пагінація замовлень' : 'Orders pagination', project: 'mobile-api' } }, 9, ['zsh', 'pnpm', 'node (vitest)']),
    ],
  };
}
