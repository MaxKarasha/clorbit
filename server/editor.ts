// "Open in editor" and "Reveal in Finder" for skill files. Only paths rebuilt from the skill inventory reach here,
// and they run through execFile with argument arrays (never a shell): `open -b <bundle> <file>`, `open -t`, `open -R`
// on macOS, `xdg-open` on Linux.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { EDITOR_NAMES, type EditorApp, type EditorChoice, type SkillDef, type SkillOpenRequest, type SkillOpenResult } from '../shared/api';
import { resolveSkillPath } from './skills-api';

export const EDITORS: Record<EditorApp, { name: string; bundle: string }> = {
  vscode: { name: EDITOR_NAMES.vscode, bundle: 'com.microsoft.VSCode' },
  cursor: { name: EDITOR_NAMES.cursor, bundle: 'com.todesktop.230313mzl4w4u92' },
  windsurf: { name: EDITOR_NAMES.windsurf, bundle: 'com.exafunction.windsurf' },
  zed: { name: EDITOR_NAMES.zed, bundle: 'dev.zed.Zed' },
  sublime: { name: EDITOR_NAMES.sublime, bundle: 'com.sublimetext.4' },
  rider: { name: EDITOR_NAMES.rider, bundle: 'com.jetbrains.rider' },
  webstorm: { name: EDITOR_NAMES.webstorm, bundle: 'com.jetbrains.WebStorm' },
  idea: { name: EDITOR_NAMES.idea, bundle: 'com.jetbrains.intellij' },
  xcode: { name: EDITOR_NAMES.xcode, bundle: 'com.apple.dt.Xcode' },
};
const AUTO_ORDER: EditorApp[] = ['vscode', 'cursor', 'zed', 'sublime'];

let detected: { at: number; v: EditorApp[] } | null = null;

/** Editors installed in /Applications or ~/Applications (macOS), by their bundle id. Cached for a minute. */
export function detectEditors(now = Date.now()): EditorApp[] {
  if (process.platform !== 'darwin') return [];
  if (detected && now - detected.at < 60_000) return detected.v;
  const bundles = new Set<string>();
  for (const dir of ['/Applications', path.join(process.env.HOME ?? '', 'Applications')]) {
    let names: string[] = [];
    try { names = fs.readdirSync(dir).filter((n) => n.endsWith('.app')); } catch { continue; }
    for (const n of names) {
      try {
        const plist = fs.readFileSync(path.join(dir, n, 'Contents', 'Info.plist'), 'utf8');
        const m = /<key>CFBundleIdentifier<\/key>\s*<string>([^<]+)<\/string>/.exec(plist);
        if (m) bundles.add(m[1]);
      } catch { /* binary plist or unreadable: skipped */ }
    }
  }
  const v = (Object.keys(EDITORS) as EditorApp[]).filter((a) => bundles.has(EDITORS[a].bundle));
  detected = { at: now, v };
  return v;
}

/** The command for an action, or null where opening is not supported. */
export function openCommand(choice: EditorChoice, action: 'editor' | 'reveal', file: string, platform: NodeJS.Platform, installed: EditorApp[]): [string, string[]] | null {
  if (platform === 'darwin') {
    if (action === 'reveal') return ['open', ['-R', file]];
    const app = choice === 'auto' ? AUTO_ORDER.find((a) => installed.includes(a)) : choice === 'system' ? undefined : choice;
    return app ? ['open', ['-b', EDITORS[app].bundle, file]] : ['open', ['-t', file]];
  }
  if (platform === 'linux') return ['xdg-open', [action === 'reveal' ? path.dirname(file) : file]];
  return null;
}

/** Opens one of a skill's files (SKILL.md by default) in the editor, or reveals it in the file manager. */
export function openSkillFile(def: SkillDef, req: SkillOpenRequest, choice: EditorChoice): Promise<SkillOpenResult> {
  const file = resolveSkillPath(def, req.rel ?? 'SKILL.md');
  if (!file) return Promise.resolve({ ok: false, error: 'not-found' });
  const installed = detectEditors();
  const cmd = openCommand(choice, req.action === 'reveal' ? 'reveal' : 'editor', file, process.platform, installed);
  if (!cmd) return Promise.resolve({ ok: false, error: 'unsupported' });
  const bundle = cmd[1][0] === '-b' ? cmd[1][1] : null;
  const app = bundle ? (Object.values(EDITORS).find((e) => e.bundle === bundle)?.name ?? undefined) : undefined;
  return new Promise((resolve) => {
    execFile(cmd[0], cmd[1], { timeout: 5000, windowsHide: true }, (err) => resolve(err ? { ok: false, error: 'failed' } : app ? { ok: true, app } : { ok: true }));
  });
}
