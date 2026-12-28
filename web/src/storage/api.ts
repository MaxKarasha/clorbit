import type { StorageAction, StorageResult } from '@shared/api';
import { withLang } from '../i18n';

/** Sends a cleanup the user has confirmed. Null: the server did not do it. */
export async function cleanStorage(a: StorageAction): Promise<StorageResult | null> {
  try {
    const r = await fetch(withLang('/api/storage/clean'), { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(a) });
    return r.ok ? ((await r.json()) as StorageResult) : null;
  } catch {
    return null;
  }
}
