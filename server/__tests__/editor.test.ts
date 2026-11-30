// "Open in editor" / "Reveal": the command for each platform and choice, the auto order, and the setting.
import { describe, expect, it } from 'vitest';
import { normalizeSettings } from '../../shared/settings';
import { openCommand } from '../editor';

const f = '/x/skills/demo/SKILL.md';

describe('openCommand', () => {
  it('macOS: a chosen editor by bundle id, the system default, reveal in Finder', () => {
    expect(openCommand('vscode', 'editor', f, 'darwin', [])).toEqual(['open', ['-b', 'com.microsoft.VSCode', f]]);
    expect(openCommand('system', 'editor', f, 'darwin', ['vscode'])).toEqual(['open', ['-t', f]]);
    expect(openCommand('vscode', 'reveal', f, 'darwin', [])).toEqual(['open', ['-R', f]]);
  });
  it('auto picks the first installed of VS Code, Cursor, Zed, Sublime; else the system default', () => {
    expect(openCommand('auto', 'editor', f, 'darwin', ['rider', 'zed'])).toEqual(['open', ['-b', 'dev.zed.Zed', f]]);
    expect(openCommand('auto', 'editor', f, 'darwin', ['sublime', 'cursor'])).toEqual(['open', ['-b', 'com.todesktop.230313mzl4w4u92', f]]);
    expect(openCommand('auto', 'editor', f, 'darwin', [])).toEqual(['open', ['-t', f]]);
  });
  it('Linux: xdg-open the file, or its folder to reveal; Windows: unsupported', () => {
    expect(openCommand('vscode', 'editor', f, 'linux', [])).toEqual(['xdg-open', [f]]);
    expect(openCommand('auto', 'reveal', f, 'linux', [])).toEqual(['xdg-open', ['/x/skills/demo']]);
    expect(openCommand('auto', 'editor', f, 'win32', [])).toBeNull();
  });
});

describe('editor setting', () => {
  it('defaults to auto and drops unknown apps', () => {
    expect(normalizeSettings({}).editor.app).toBe('auto');
    expect(normalizeSettings({ editor: { app: 'nope' } }).editor.app).toBe('auto');
    expect(normalizeSettings({ editor: { app: 'zed' } }).editor.app).toBe('zed');
    expect(normalizeSettings({ editor: { app: 'system' } }).editor.app).toBe('system');
  });
});
