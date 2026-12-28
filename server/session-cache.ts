// A small LRU for views parsed on demand from a session's transcripts (detail, replay): an entry is valid while its
// signature — which files it was built from and how large they were — stays the same.
import type { Store } from './store';
import type { FileSummary } from './types';

export class SignedLru<T> {
  private map = new Map<string, { sig: string; v: T }>();
  constructor(private max: number) {}

  get(key: string, sig: string): T | null {
    const hit = this.map.get(key);
    if (!hit || hit.sig !== sig) return null;
    this.map.delete(key);
    this.map.set(key, hit);
    return hit.v;
  }

  set(key: string, sig: string, v: T) {
    this.map.set(key, { sig, v });
    if (this.map.size > this.max) this.map.delete(this.map.keys().next().value!);
  }
}

/** Changes when a transcript grows, appears or is deleted from disk. */
export const filesSig = (store: Store, files: FileSummary[]): string =>
  files.map((f) => `${f.path}:${f.size}:${store.isMissing(f.path) ? 'gone' : ''}`).sort().join('|');
