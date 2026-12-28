// Prompts for a pause: a focused /compact while the cache is warm, and a handoff that starts a new session from what
// Clorbit already knows (so the old session's context is not read again).
import type { AgentChanges, SessionDetail } from '@shared/api';
import { t } from '../i18n';

const MAX_FILES = 25;
const MAX_PROMPTS = 6;

export const compactPrompt = () => t('pause.compactPrompt');

export function handoffPrompt(d: SessionDetail, changes: AgentChanges | null, branch: string | null): string {
  const s = d.summary;
  const prompts = d.timeline.filter((e) => e.kind === 'prompt' && e.agentId === 'main').slice(-MAX_PROMPTS).map((e) => `- ${e.label}`);
  const files = (changes?.files ?? []).filter((f) => f.edits > 0);
  const list = files.slice(0, MAX_FILES).map((f) => `- ${f.path} (+${f.added} −${f.removed})`);
  if (files.length > MAX_FILES) list.push(`- ${t('pause.h.more', { n: files.length - MAX_FILES })}`);
  const block = (title: string, lines: string[]) => (lines.length ? `${title}\n${lines.join('\n')}` : null);
  return [
    t('pause.h.intro'),
    [s.title && t('pause.h.goal', { title: s.title }), t('pause.h.folder', { cwd: s.cwd }), branch && t('pause.h.branch', { branch })].filter(Boolean).join('\n'),
    block(t('pause.h.prompts'), prompts),
    block(t('pause.h.files'), list),
    block(t('pause.h.last'), d.tree.lastText ? [d.tree.lastText] : []),
    t('pause.h.outro', { id: s.sessionId }),
  ].filter(Boolean).join('\n\n');
}
