import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SKILLS_DISCOVERING_NOTE } from '@rotaris/contracts';
import { shadowTooltip, SKILLS_EMPTY, SkillsSettings, type SkillsSettingsProps } from './SkillsSettings.js';

describe('the Source cell tooltip for a shadowing skill (REQ-WORKSPACE-067, REQ-SHELL-044)', () => {
  it('names one ignored duplicate in the singular and several in the plural, one path per line', () => {
    expect(shadowTooltip(['/home/u/.rotaris/skills/pdf/SKILL.md'])).toBe('Workspace skill wins. Ignored duplicate:\n/home/u/.rotaris/skills/pdf/SKILL.md');
    expect(shadowTooltip(['/a/SKILL.md', '/b/SKILL.md'])).toBe('Workspace skill wins. Ignored duplicates:\n/a/SKILL.md\n/b/SKILL.md');
  });
});

describe('the list before there is an answer about the catalogue (OQ-386 point 1)', () => {
  const render = (props: Partial<SkillsSettingsProps>) => renderToStaticMarkup(createElement(SkillsSettings, {
    state: null, workspace: 'C:/w', onLoadMode: () => undefined, onInvocationMode: () => undefined, onEnabled: () => undefined,
    onRescan: async () => ({ ok: true as const, count: 0, skipped: 0 }), onLoadFile: async () => ({ ok: true as const, cancelled: true }), ...props,
  }));
  it('says the skills are being discovered, and never that none were', () => {
    const html = render({ listNote: SKILLS_DISCOVERING_NOTE() });
    expect(html).toContain(SKILLS_DISCOVERING_NOTE());
    expect(html).not.toContain(SKILLS_EMPTY());
  });
  it('shows the refusal a read met in the list place', () => {
    const html = render({ listNote: 'The portable skills could not be read: EIO' });
    expect(html).toContain('The portable skills could not be read: EIO');
    expect(html).not.toContain(SKILLS_EMPTY());
  });
  it('says none were discovered only on an answer', () => {
    expect(render({ state: { enabled: true, skills: [], skipped: [] }, listNote: null })).toContain(SKILLS_EMPTY());
  });
  it('keeps the no-workspace sentence whatever the note says', () => {
    const html = render({ workspace: null, listNote: SKILLS_DISCOVERING_NOTE() });
    expect(html).toContain('No workspace is open');
    expect(html).not.toContain(SKILLS_DISCOVERING_NOTE());
  });
});

describe('Skills List/Rules table (REQ-WORKSPACE-067, PD-CONFIG-011)', () => {
  it('renders discovered/skipped counts, compact inline entry with path, and real Invocation/Load selects', () => {
    const html = renderToStaticMarkup(createElement(SkillsSettings, {
      workspace: '/repo',
      home: '/home/u',
      state: {
        enabled: true,
        skills: [{
          name: 'code-review',
          declaredName: 'code-review',
          description: 'Independent review pass on the delivered head.',
          path: '/repo/.agents/skills/code-review/SKILL.md',
          directory: '/repo/.agents/skills/code-review',
          scope: 'project',
          triggers: ['review', 'pr'],
          shadowed: [],
          loadMode: 'name-only',
          invocationMode: 'default',
          forcedThisSession: false,
          userInvocable: true,
        }],
        skipped: [{ path: '/repo/.agents/skills/legacy/SKILL.md', reason: 'missing description' }],
      },
      pending: { enabled: true, overrides: { 'code-review': 'on' }, invocationOverrides: { 'code-review': 'manual-only' } },
      onLoadMode: () => undefined,
      onInvocationMode: () => undefined,
      onEnabled: () => undefined,
      onRescan: async () => ({ ok: true as const, count: 1, skipped: 1 }),
      onLoadFile: async () => ({ ok: true as const, cancelled: true }),
    }));
    // PD-CONFIG-017 revision 2 §1: the count sits in the section head beside the switch and the actions.
    expect(html).toContain('data-testid="skills-count"><span class="mono">1</span> found · <span class="mono">1</span> skipped</span>');
    expect(html).toContain('<th>Trigger</th>');
    expect(html).toContain('<td class="text-secondary settings__skill-trigger">review, pr</td>');
    expect(html).toContain('settings__skill-lead');
    expect(html).toContain('aria-label="Invocation policy for code-review"');
    expect(html).toContain('aria-label="Load policy for code-review"');
    expect(html).toContain('data-load="on"');
    expect(html).toContain('data-invocation="manual-only"');
    expect(html).toContain('data-testid="skill-skipped"');
  });
});
