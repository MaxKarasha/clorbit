// Settings: the apps behind "Open in terminal" and "Open in editor".
import { useMemo } from 'react';
import { EDITOR_APPS, EDITOR_NAMES, TERMINAL_APPS, TERMINAL_NAMES, type EditorChoice, type TerminalChoice } from '@shared/api';
import { isEditorChoice, isTerminalChoice } from '@shared/settings';
import { t, tp } from '../../i18n';
import { useData } from '../../lib/api';
import { updateSettings, useAbout, useSettings } from '../../lib/settings';
import { Row, Section } from './controls';

/** "Open in terminal": which app, and what is detected for the live sessions right now. */
export function Terminal({ demo }: { demo: boolean }) {
  const choice = useSettings().terminal.app;
  const { live } = useData();
  const groups = useMemo(() => {
    const m = new Map<string, { name: string; precision: 'tab' | 'app' | 'none'; n: number }>();
    for (const s of live?.sessions ?? []) {
      if (!s.alive || !s.terminal) continue;
      const name = s.terminal.name ?? '?';
      const key = `${name}|${s.terminal.precision}`;
      const g = m.get(key) ?? { name, precision: s.terminal.precision, n: 0 };
      g.n++;
      m.set(key, g);
    }
    return [...m.values()].sort((a, b) => b.n - a.n);
  }, [live]);
  const precision = (p: 'tab' | 'app' | 'none') => t(p === 'tab' ? 'term.set.precision.tab' : p === 'app' ? 'term.set.precision.app' : 'term.set.unreachable');
  return (
    <Section id="terminal" title={t('set.sec.terminal')}>
      <Row title={t('term.set.app')} desc={t('term.set.app.d')} id="term-app">
        <select
          className="set-select"
          value={choice}
          aria-labelledby="term-app"
          onChange={(e) => isTerminalChoice(e.target.value) && updateSettings({ terminal: { app: e.target.value as TerminalChoice } })}
        >
          <option value="auto">{t('term.set.auto')}</option>
          {TERMINAL_APPS.map((a) => (
            <option key={a} value={a}>
              {TERMINAL_NAMES[a]}
            </option>
          ))}
          <option value="off">{t('term.set.off')}</option>
        </select>
      </Row>
      <Row title={t('term.set.now')} desc={t('term.set.now.d')}>
        {demo ? (
          <span className="set-row__desc">{t('term.set.demo')}</span>
        ) : choice === 'off' ? (
          <span className="set-row__desc">{t('term.set.off')}</span>
        ) : groups.length ? (
          <ul className="term-list">
            {groups.map((g) => (
              <li key={`${g.name}|${g.precision}`} className={`term-list__item term-list__item--${g.precision}`}>
                <b>{g.name}</b> · {precision(g.precision)} · <span className="mono">{tp('term.set.sessions', g.n)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <span className="set-row__desc">{t('term.set.none')}</span>
        )}
      </Row>
    </Section>
  );
}

/** "Open in editor" for skill files: which app, and which known editors are installed. */
export function Editor({ demo }: { demo: boolean }) {
  const choice = useSettings().editor.app;
  const about = useAbout();
  const found = about?.editors ?? [];
  return (
    <Section id="editor" title={t('set.sec.editor')}>
      <Row title={t('ed.set.app')} desc={t('ed.set.app.d')} id="ed-app">
        <select
          className="set-select"
          value={choice}
          aria-labelledby="ed-app"
          onChange={(e) => isEditorChoice(e.target.value) && updateSettings({ editor: { app: e.target.value as EditorChoice } })}
        >
          <option value="auto">{t('ed.set.auto')}</option>
          {EDITOR_APPS.map((a) => (
            <option key={a} value={a}>
              {demo || !about || found.includes(a) ? EDITOR_NAMES[a] : t('ed.set.notInstalled', { name: EDITOR_NAMES[a] })}
            </option>
          ))}
          <option value="system">{t('ed.set.system')}</option>
        </select>
      </Row>
      <Row title={t('ed.set.now')} desc={t('ed.set.now.d')}>
        <span className="set-row__desc">
          {demo ? t('term.set.demo') : found.length ? found.map((a) => EDITOR_NAMES[a]).join(', ') : t('ed.set.none')}
        </span>
      </Row>
    </Section>
  );
}
