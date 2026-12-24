import { languagesOffered } from '@rotaris/i18n';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { THEMES } from '@rotaris/contracts';
import { AppearanceSettings, PANELS_RESET_NOTICE, type AppearanceSettingsProps } from './AppearanceSettings.js';
import { CONTRAST_AXIS_MAX } from './appearance-figures.js';
import { TOOL_ROWS, TRANSCRIPT_ROWS } from './DisplaySettings.js';

/**
 * PD-SHELL-021 (R-150): the Appearance page's own shape — a band of theme plates, four bands of reach, one control per
 * preference, and the explanations the bands carry behind their ⓘ. Drawn as static markup, the way the Settings pages'
 * other cases are (what the built app does with a press is the settings proof's reading, not this file's).
 */
const props = (over: Partial<AppearanceSettingsProps> = {}): AppearanceSettingsProps => ({
  themes: THEMES,
  activeTheme: 'rotaris-dim',
  onTheme: async () => ({ ok: true as const }),
  language: { offered: languagesOffered(false), stored: 'system', onChange: async () => ({ ok: true as const }) },
  reducedMotion: false,
  onReducedMotion: async () => ({ ok: true as const }),
  desktopNotifications: { on: true, supported: true, onChange: async () => ({ ok: true as const }) },
  agentPopout: false,
  onAgentPopout: () => undefined,
  terminalPopout: false,
  onTerminalPopout: async () => ({ ok: true as const }),
  worktreeCleanupPrompt: true,
  onWorktreeCleanupPrompt: async () => ({ ok: true as const }),
  onResetPanels: async () => ({ ok: true as const }),
  display: {
    autoCollapseTools: false,
    groupTools: true,
    showReasoning: false,
    onAutoCollapseTools: async () => ({ ok: true as const }),
    onGroupTools: async () => ({ ok: true as const }),
    onShowReasoning: async () => ({ ok: true as const }),
  },
  ...over,
});
const draw = (over: Partial<AppearanceSettingsProps> = {}) => renderToStaticMarkup(createElement(AppearanceSettings, props(over)));

describe('Settings › Appearance (PD-SHELL-021)', () => {
  it('draws the themes as one radiogroup of one plate per registered theme, in registry order, the running one checked', () => {
    const html = draw();
    expect((html.match(/role="radiogroup"/g) ?? [])).toHaveLength(1);
    expect(html).toContain('aria-label="Theme"');
    expect((html.match(/role="radio"/g) ?? [])).toHaveLength(THEMES.length);
    expect([...html.matchAll(/data-theme-option="([^"]+)"/g)].map((m) => m[1])).toEqual(THEMES.map((t) => t.name));
    expect((html.match(/data-theme-active="true"/g) ?? [])).toHaveLength(1);
    expect(html).toContain('data-theme-option="rotaris-dim"');
    const active = /<button[^>]*data-theme-active="true"[^>]*>/.exec(html)?.[0] ?? '';
    expect(active).toContain('aria-checked="true"');
    // Every plate names its theme and its own dark/light word, and states its description as its accessible description.
    for (const t of THEMES) {
      expect(html).toContain(t.label);
      expect(html).toContain(`${t.label} is a ${t.dark ? 'dark' : 'light'} theme. ${t.description}`);
    }
  });

  it('states each band\'s reach as the length of the list the band draws, never a figure beside it', () => {
    const html = draw();
    /** The band's own slice of the page, so a row is counted where it is drawn. */
    const within = (band: string): string => {
      const from = html.indexOf(`data-testid="appearance-band-${band}"`);
      expect(from).toBeGreaterThan(-1);
      const to = html.indexOf('data-testid="appearance-band-', from + 1);
      return html.slice(from, to === -1 ? undefined : to);
    };
    const reach = (band: string): string => new RegExp(`data-testid="appearance-reach-${band}">([^<]*)<`).exec(within(band))?.[1] ?? '';
    const settings = (band: string): number => Number(/^(\d+) settings?$/.exec(reach(band))?.[1] ?? NaN);
    // The themes' band counts the registry it draws, axis included.
    expect(reach('themes')).toBe(`${THEMES.length} registered · contrast axis 0–${CONTRAST_AXIS_MAX}:1`);
    // Every other band counts the rows drawn under it: the figure is the list's own length, so a row that joins one of
    // these lists moves the number with it and this case needs no edit.
    for (const band of ['every-window', 'this-window', 'transcript-rows', 'tool-call-rows']) {
      const rows = (within(band).match(/class="settings__action"/g) ?? []).length;
      expect(rows).toBeGreaterThan(0);
      expect(settings(band)).toBe(rows);
    }
    // The two bands the Display rows make count those rows' own exported lists.
    expect(settings('transcript-rows')).toBe(TRANSCRIPT_ROWS.length);
    expect(settings('tool-call-rows')).toBe(TOOL_ROWS.length);
    expect(reach('every-window')).toBe('3 settings');
    expect(reach('this-window')).toMatch(/^\d+ settings$/);
  });

  it('carries the one desktop notifications switch, and says where the system shows none (PD-NOTIFY-004 clauses 4 and 5)', () => {
    expect(draw()).toContain('data-testid="desktop-notifications"');
    expect(draw()).toContain('Desktop notifications is enabled.');
    expect(draw()).not.toContain('desktop-notifications-unsupported');
    expect(draw({ desktopNotifications: { on: false, supported: false, onChange: async () => ({ ok: true as const }) } })).toContain('This system shows no desktop notifications.');
  });

  it('offers REQ-CONFIG-400\'s Interface controls, the agent pop-out among them, each written at once', () => {
    const html = draw();
    expect(html).toContain('data-testid="agent-pop-out-toggle"');
    expect(html).toContain('data-testid="terminal-popout"');
    expect(html).toContain('data-testid="worktree-cleanup-prompt"');
    expect(html).toContain('data-testid="reduce-motion-toggle"');
    expect(html).toContain('Open the terminal window when a command starts');
    expect(html).toContain('Prompt to delete worktrees after merge');
    // The post-merge prompt itself is owed (REQ-GIT-135): the switch says so rather than promising an effect, and the
    // sentence a person opens names no requirement id — the id stands in the code (PD-SHELL-021 clause 5).
    expect(html).toContain('The prompt itself is not built yet, so this switch records what it will do when it is.');
    expect(html).not.toMatch(/REQ-[A-Z]+-\d+/);
  });

  it('offers one control whose accessible name is exactly "Reset panel sizes" and no confirmation (REQ-SHELL-070)', () => {
    const html = draw();
    expect((html.match(/>Reset panel sizes</g) ?? [])).toHaveLength(1);
    expect(html).toContain('returns to its declared default size, including the views not on screen');
    expect(html).not.toContain('already use their declared defaults');
  });

  it('carries REQ-CONFIG-403/472\'s display controls as the last two bands\' rows, with the same ids and test ids', () => {
    const html = draw();
    for (const id of ['auto-collapse-tools', 'group-tools', 'show-reasoning', 'show-tool-results', 'tool-result-lines', 'show-tool-inputs', 'tool-input-lines']) {
      expect(html).toContain(`data-testid="${id}"`);
    }
    // The lock of REQ-CONFIG-472 lives on the input cap's own description, and the four fields are drawn disabled with
    // no configuration service at all (REQ-CONFIG-424), which is the state this case is handed.
    expect(html).toContain('Locked while the inputs are not drawn');
    expect(html).toContain('No configuration service, so these four cannot be read or changed here.');
    const inputCap = /<select[^>]*data-testid="tool-input-lines"[^>]*>/.exec(html)?.[0] ?? '';
    expect(inputCap).toContain('disabled');
  });

  it('says nothing about a reset before one is pressed', () => {
    expect(draw()).not.toContain(PANELS_RESET_NOTICE());
  });
});
