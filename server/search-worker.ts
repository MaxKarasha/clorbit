// Worker thread of the conversation search: owns the index, answers queries between the files it reads.
import { parentPort, workerData } from 'node:worker_threads';
import { SearchIndex, type IndexFile } from './search-index';

export type SearchRequest = { id: number; sync: IndexFile[] } | { id: number; q: string };

const index = new SearchIndex((workerData as { file: string }).file);
const post = (m: unknown) => parentPort!.postMessage(m);

parentPort!.on('message', async (m: SearchRequest) => {
  try {
    if ('sync' in m) {
      await index.sync(m.sync, (done, total) => post({ progress: { done, total } }));
      post({ id: m.id, result: null });
    } else post({ id: m.id, result: index.query(m.q) });
  } catch (e) {
    post({ id: m.id, error: String((e as Error)?.message ?? e) });
  }
});
