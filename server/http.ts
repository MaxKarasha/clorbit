// HTTP plumbing without knowledge of the routes: JSON responses, request bodies, the local-page guard, static files.
import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import { errorText } from './i18n';

export function json(res: http.ServerResponse, code: number, body: unknown) {
  const s = JSON.stringify(body);
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(s);
}

export function readBody(req: http.IncomingMessage, limit = 2_000_000): Promise<string> {
  return new Promise((resolve, reject) => {
    let n = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => { n += c.length; if (n > limit) { reject(new Error(errorText('en').tooLarge)); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const LOCAL_NAMES = new Set(['127.0.0.1', 'localhost', '[::1]']);

/**
 * The request was addressed to this machine by a local name. A web site can point its own domain at 127.0.0.1 (DNS
 * rebinding) and would then read the answers as same-origin; its requests still carry that domain in Host.
 */
export function localHost(req: http.IncomingMessage): boolean {
  const h = req.headers.host;
  if (!h) return true; // HTTP/1.0 tools; browsers always send it
  return LOCAL_NAMES.has(h.replace(/:\d+$/, '').toLowerCase());
}

/** Writes from the UI must come from a local page: a cross-site page in the browser cannot change settings. */
export function localOrigin(req: http.IncomingMessage): boolean {
  const o = req.headers.origin;
  if (!o) return true;
  try { return LOCAL_NAMES.has(new URL(o).hostname); } catch { return false; }
}

/** A cross-site form cannot send this content type. */
export const isJson = (req: http.IncomingMessage): boolean => String(req.headers['content-type'] ?? '').includes('application/json');

/** decodeURIComponent that answers null instead of throwing on a malformed escape. */
export function decode(s: string): string | null {
  try { return decodeURIComponent(s); } catch { return null; }
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.json': 'application/json',
  '.ico': 'image/x-icon', '.webp': 'image/webp',
};

export function serveStatic(res: http.ServerResponse, dir: string, urlPath: string) {
  const safe = path.normalize(decodeURIComponent(urlPath)).replace(/^(\.\.[/\\])+/, '');
  let file = path.join(dir, safe);
  if (!file.startsWith(dir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dir, 'index.html');
  if (!fs.existsSync(file)) { res.writeHead(404); res.end('dist is not built: run pnpm build'); return; }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream', 'cache-control': file.endsWith('index.html') ? 'no-store' : 'public, max-age=3600' });
  fs.createReadStream(file).pipe(res);
}
