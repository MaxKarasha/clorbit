// Entry point of the single-file bundle (plugin/app/server.mjs, built by scripts/build.mjs).
// The bundle starts its own workers from the same file, so it picks its role by thread:
// the main thread runs the HTTP server, worker threads run the scanner or the conversation search.
import { isMainThread, workerData } from 'node:worker_threads';

if (isMainThread) await import('./index');
else if ((workerData as { role?: string } | null)?.role === 'search') await import('./search-worker');
else await import('./scan-worker');
