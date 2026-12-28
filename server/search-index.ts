// Full-text index of what was said in sessions: your prompts and the agents' texts (no tool calls or results, which are
// ~99.9 % of the transcripts' bytes). A SQLite FTS5 file of its own next to clorbit.db, a copy that can be deleted at
// any time. Used only from the search worker (search-worker.ts), so neither reading nor querying blocks the server.
import fs from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import type { SearchHit } from '../shared/api.ts';
import { loadSqlite } from './db';
import { parseLine, readLines, type LineSink } from './lines';
import { parseTs } from './util';

/** Bump to rebuild the index from scratch. */
const VERSION = 1;
const MAX_TEXT = 20_000;
const MAX_SESSIONS = 20;
/** Marks around the matched words of a snippet; the page turns them into <mark>. */
export const MARK = { open: '\u0001', close: '\u0002' } as const;

export interface IndexFile { path: string; sessionId: string; agentId: string | null; size: number }

const ASSISTANT = Buffer.from('"type":"assistant"');
const USER = Buffer.from('"type":"user"');
const TOOL_RESULT = Buffer.from('"tool_use_id"');
const TEXT = Buffer.from('"type":"text"');
/** How far into a line the record's own type is looked for. */
const HEAD = 2000;

/** What Claude Code adds around a prompt is not what the user wrote. */
export function cleanText(s: string): string {
  return s
    .replace(/<(system-reminder|local-command-[\w-]+|command-message|task-notification)>[\s\S]*?<\/\1>/g, ' ')
    .replace(/<\/?command-(?:name|args)>/g, ' ')
    .replace(/[\u0000-\u0008]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TEXT);
}

interface Doc { ts: number; role: 'user' | 'assistant'; text: string }

class TextSink implements LineSink {
  docs: Doc[] = [];
  skipped() { /* service blobs hold no conversation */ }
  line(buf: Buffer) {
    const head = buf.subarray(0, HEAD);
    const assistant = head.indexOf(ASSISTANT) >= 0;
    if (assistant ? buf.indexOf(TEXT) < 0 : head.indexOf(USER) < 0 || buf.indexOf(TOOL_RESULT) >= 0) return;
    const d = parseLine(buf);
    const msg = d?.message;
    if (!msg || d.isMeta || d.sourceToolUseID || msg.model === '<synthetic>') return;
    const role = d.type === 'assistant' ? 'assistant' : d.type === 'user' ? 'user' : null;
    if (!role) return;
    const raw = typeof msg.content === 'string' ? msg.content
      : Array.isArray(msg.content) ? msg.content.filter((b: any) => b?.type === 'text' && typeof b.text === 'string').map((b: any) => b.text).join('\n') : '';
    const text = cleanText(raw);
    if (text) this.docs.push({ ts: parseTs(d.timestamp) ?? 0, role, text });
  }
}

/** The user's words as an FTS5 query: every word must be there, each as a prefix. Null: nothing to look for. */
export function ftsQuery(q: string): string | null {
  const words = q.normalize('NFC').match(/[\p{L}\p{N}_]+/gu) ?? [];
  return words.length ? words.slice(0, 12).map((w) => `"${w}"*`).join(' ') : null;
}

export class SearchIndex {
  private db: DatabaseSync;

  constructor(file: string) {
    const { DatabaseSync } = loadSqlite();
    this.db = new DatabaseSync(file);
    // The index repeats private conversations: readable by the user only.
    if (file !== ':memory:') try { fs.chmodSync(file, 0o600); } catch { /* not supported here */ }
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
    const v = (this.db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
    if (v !== VERSION) {
      this.db.exec(`
        DROP TABLE IF EXISTS fts; DROP TABLE IF EXISTS docs; DROP TABLE IF EXISTS files;
        CREATE TABLE files (id INTEGER PRIMARY KEY, path TEXT NOT NULL UNIQUE, session TEXT NOT NULL, agent TEXT, size INTEGER NOT NULL, offset INTEGER NOT NULL);
        CREATE TABLE docs (id INTEGER PRIMARY KEY, file INTEGER NOT NULL, ts INTEGER NOT NULL, role TEXT NOT NULL, text TEXT NOT NULL);
        CREATE INDEX docs_file ON docs(file);
        CREATE VIRTUAL TABLE fts USING fts5(text, content='docs', content_rowid='id', tokenize='unicode61 remove_diacritics 0');
        PRAGMA user_version = ${VERSION};`);
    }
  }

  private tx(fn: () => void) {
    this.db.exec('BEGIN');
    try { fn(); this.db.exec('COMMIT'); } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }

  private dropDocs(file: number) {
    this.db.prepare("INSERT INTO fts(fts, rowid, text) SELECT 'delete', id, text FROM docs WHERE file = ?").run(file);
    this.db.prepare('DELETE FROM docs WHERE file = ?').run(file);
  }

  /**
   * Brings the index in line with the transcripts on disk: reads only new bytes, and forgets what Claude Code has
   * deleted. `onProgress` is called between files, where queries get their turn too.
   */
  async sync(list: IndexFile[], onProgress: (done: number, total: number) => void = () => {}): Promise<void> {
    const known = new Map((this.db.prepare('SELECT id, path, size, offset FROM files').all() as unknown as { id: number; path: string; size: number; offset: number }[]).map((r) => [r.path, r]));
    const wanted = new Set(list.map((f) => f.path));
    const gone = [...known.values()].filter((r) => !wanted.has(r.path));
    if (gone.length) this.tx(() => { for (const r of gone) { this.dropDocs(r.id); this.db.prepare('DELETE FROM files WHERE id = ?').run(r.id); } });
    const todo = list.filter((f) => known.get(f.path)?.size !== f.size);
    onProgress(0, todo.length);
    for (let i = 0; i < todo.length; i++) {
      const f = todo[i];
      const prev = known.get(f.path);
      // A transcript only grows; a shorter one was replaced.
      const restart = !prev || f.size < prev.offset;
      const sink = new TextSink();
      let offset: number;
      try { offset = await readLines(f.path, restart ? 0 : prev.offset, sink); } catch { continue; } // deleted meanwhile
      this.tx(() => {
        if (prev && restart) this.dropDocs(prev.id);
        this.db.prepare('INSERT INTO files (path, session, agent, size, offset) VALUES (?, ?, ?, ?, ?) ON CONFLICT(path) DO UPDATE SET size = excluded.size, offset = excluded.offset')
          .run(f.path, f.sessionId, f.agentId, f.size, offset);
        const { id } = this.db.prepare('SELECT id FROM files WHERE path = ?').get(f.path) as { id: number };
        const doc = this.db.prepare('INSERT INTO docs (file, ts, role, text) VALUES (?, ?, ?, ?)');
        const fts = this.db.prepare('INSERT INTO fts (rowid, text) VALUES (?, ?)');
        for (const d of sink.docs) fts.run(doc.run(id, d.ts, d.role, d.text).lastInsertRowid, d.text);
      });
      onProgress(i + 1, todo.length);
    }
  }

  /** Sessions where every word was said in one message, the latest mention first. */
  query(q: string, limit = MAX_SESSIONS): SearchHit[] {
    const match = ftsQuery(q);
    if (!match) return [];
    const rows = this.db.prepare(`
      SELECT d.id, d.ts, d.role, f.session, f.agent FROM fts JOIN docs d ON d.id = fts.rowid JOIN files f ON f.id = d.file
      WHERE fts MATCH ? ORDER BY d.ts DESC LIMIT 5000`).all(match) as unknown as { id: number; ts: number; role: 'user' | 'assistant'; session: string; agent: string | null }[];
    const hits = new Map<string, SearchHit & { id: number }>();
    for (const r of rows) {
      const h = hits.get(r.session);
      if (h) h.count++;
      else if (hits.size < limit) hits.set(r.session, { id: r.id, sessionId: r.session, ts: r.ts, role: r.role, agentId: r.agent, count: 1, snippet: '' });
    }
    const snip = this.db.prepare(`SELECT snippet(fts, 0, '${MARK.open}', '${MARK.close}', '…', 18) AS s FROM fts WHERE fts MATCH ? AND rowid = ?`);
    return [...hits.values()].map(({ id, ...h }) => ({ ...h, snippet: (snip.get(match, id) as { s: string } | undefined)?.s ?? '' }));
  }

  close() { this.db.close(); }
}
