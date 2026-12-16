import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { THEMES, type OnboardingView } from '@rotaris/contracts';
import { FIRST_RUN_MODE, FirstRunSetup, firstRunMode, homeRelative, modelName, projectName, stepFor, stepState, applyThemeChoice, themeAfterKey, themeKeyOrigin, type FirstRunSetupProps } from './FirstRunSetup.js';

const CHOICES: OnboardingView['providers']['choices'] = [
  { id: 'openai-compatible', displayName: 'OpenAI-compatible endpoint (custom URL)', method: 'api-key', methodLabel: 'Paste an API key', hint: 'Custom endpoint.', defaultBaseUrl: 'https://api.openai.com/v1', custom: true, available: true, unavailabilityReason: null },
  { id: 'copilot', displayName: 'GitHub Copilot', method: 'device-code', methodLabel: 'Device code', hint: '', defaultBaseUrl: null, custom: false, available: true, unavailabilityReason: null },
  { id: 'deepseek', displayName: 'DeepSeek', method: 'api-key', methodLabel: 'Paste an API key', hint: 'DeepSeek.', defaultBaseUrl: null, custom: false, available: true, unavailabilityReason: null },
];
const view = (over: { chosen?: boolean; path?: string | null; repository?: boolean; general?: boolean; authenticated?: OnboardingView['providers']['authenticated'] } = {}): OnboardingView => ({
  owed: true,
  project: { chosen: over.chosen ?? false, path: over.path === undefined ? '/home/ada/code/atlas-billing' : over.path, general: over.general ?? false, startedIn: over.repository ? '/home/ada/code/atlas-billing' : null },
  providers: { authenticated: over.authenticated ?? [], choices: CHOICES },
});
const ok = async () => ({ ok: true as const });
const THEME_PROPS = { themes: THEMES, activeTheme: 'rotaris-dim', onTheme: ok } as const;
const render = (v: OnboardingView, config: FirstRunSetupProps['config'] = null, theme: Pick<FirstRunSetupProps, 'themes' | 'activeTheme' | 'onTheme'> = THEME_PROPS) => renderToStaticMarkup(createElement(FirstRunSetup, {
  version: '0.1.0', home: '/home/ada', view: v, config,
  onChooseProject: ok, onSignIn: async () => ({ outcome: 'cancelled' as const }), onAssignSlot: ok, onSetMode: ok, onSubmit: ok, onFinish: () => undefined,
  ...theme,
}));
const LOCAL = [{ id: 'openai-compatible--local', displayName: 'Local', modelCount: 1 }];

describe('the first-launch setup (PD-WORKSPACE-010)', () => {
  it('derives its step from the facts: the first thing still owed', () => {
    expect(stepFor(view())).toBe('project');
    expect(stepFor(view({ chosen: true }))).toBe('model');
    expect(stepFor(view({ chosen: true, authenticated: LOCAL }))).toBe('prompt');
    // A provider signed in before any project was chosen does not skip the project.
    expect(stepFor(view({ authenticated: LOCAL }))).toBe('project');
  });

  it('words each step against the current one', () => {
    expect((['project', 'model', 'prompt'] as const).map((s) => stepState(s, 'model'))).toEqual(['done', 'now', 'waiting']);
  });

  it('names a project by its folder, a model without its provider, and a path from the home directory', () => {
    expect(projectName('/home/ada/code/atlas-billing/')).toBe('atlas-billing');
    expect(projectName('C:\\\\code\\\\atlas')).toBe('atlas');
    expect(projectName('/')).toBe('/');
    expect(modelName('openai-compatible--local/ds41')).toBe('ds41');
    expect(modelName('ds41')).toBe('ds41');
    expect(homeRelative('/home/ada/code/atlas', '/home/ada')).toBe('~/code/atlas');
    expect(homeRelative('/home/adam/code', '/home/ada')).toBe('/home/adam/code');
    expect(homeRelative('/srv/x', undefined)).toBe('/srv/x');
  });

  it('proposes the autonomous mode to everyone (clause 5)', () => {
    expect(FIRST_RUN_MODE).toBe('autonomous');
  });

  it('is a modal surface that can be skipped from every step, with one filled control', () => {
    for (const v of [view(), view({ chosen: true }), view({ chosen: true, authenticated: LOCAL })]) {
      const html = render(v);
      expect(html).toContain('role="dialog"');
      expect(html).toContain('aria-modal="true"');
      expect(html).toContain('data-action="skip-setup"');
      expect((html.match(/btn-primary/g) ?? []).length + (html.match(/strip-send/g) ?? []).length).toBe(1);
    }
  });

  it('offers to continue without a project, and names that choice once made (PD-WORKSPACE-011)', () => {
    const asked = render(view({ path: '/data/rotaris/general-workspace', general: true }));
    expect(asked).toContain('data-action="no-project"');
    expect(asked).toContain('Continue without a project');
    expect(asked).not.toContain('general-workspace');
    const taken = render(view({ path: '/data/rotaris/general-workspace', general: true, chosen: true }));
    expect(taken).toContain('No project');
    expect(taken).not.toContain('data-action="no-project"');
    expect(taken).not.toContain('general-workspace');
  });

  it('proposes ask with no project and autonomous with one (PD-WORKSPACE-011 clause 5)', () => {
    expect(firstRunMode(true)).toBe('ask');
    expect(firstRunMode(false)).toBe(FIRST_RUN_MODE);
  });

  it('asks for a folder, and offers the folder it was started in only when that is a repository', () => {
    const plain = render(view());
    expect(plain).toContain('Choose a folder…');
    expect(plain).not.toContain('Use this folder');
    const repository = render(view({ repository: true }));
    expect(repository).toContain('Use this folder');
    expect(repository).toContain('~/code/atlas-billing');
    expect(repository).toContain('Choose another folder…');
  });

  it('offers a provider that signs in by its own flow or through the local tool, each said in its own words, where the root carries that sign-in (R-111, R-112)', () => {
    const choices: OnboardingView['providers']['choices'] = [...CHOICES,
      { id: 'codex', displayName: 'OpenAI Codex', method: 'browser-pkce', methodLabel: 'Sign in on a browser page', hint: '', defaultBaseUrl: null, custom: false, available: true, unavailabilityReason: null },
      { id: 'claude-code', displayName: 'Claude Code (subscription)', method: 'api-key', methodLabel: 'Paste an API key', hint: '', defaultBaseUrl: null, custom: false, available: true, unavailabilityReason: null, localInstruction: 'Rotaris will use the Claude Code tool.' },
    ];
    const html = renderToStaticMarkup(createElement(FirstRunSetup, {
      version: '0.1.0', home: '/home/ada', view: { ...view({ chosen: true }), providers: { authenticated: [], choices } }, config: null,
      onChooseProject: ok, onSignIn: async () => ({ outcome: 'cancelled' as const }), onAuthenticate: async () => ({ outcome: 'cancelled' as const }), onAssignSlot: ok, onSetMode: ok, onSubmit: ok, onFinish: () => undefined,
      ...THEME_PROPS,
    }));
    expect(html).not.toMatch(/data-choice="(copilot|codex|claude-code)"[^>]*disabled/);
    expect(html).toContain('Sign in with a code at the provider');
    expect(html).toContain('Sign in on a browser page');
    expect(html).toContain('Your subscription, through Claude Code on this computer');
  });

  it('lists the catalogue as one radio group and disables a provider whose sign-in the surface cannot carry, saying so', () => {
    const html = render(view({ chosen: true }));
    expect(html).toContain('role="radiogroup"');
    expect((html.match(/role="radio"/g) ?? []).length).toBe(CHOICES.length);
    expect(html).toMatch(/data-choice="copilot"[^>]*disabled/);
    expect(html).toContain('Sign-in is not available here');
    expect(html).toContain('type="password"');
  });

  it('states the connected provider and the three assigned models, the picker closed until asked for', () => {
    const html = render(view({ chosen: true, authenticated: LOCAL }), { slots: { large_model: 'openai-compatible--local/ds41', medium_model: 'openai-compatible--local/ds41', small_model: null }, models: ['openai-compatible--local/ds41'] });
    // The facts stand at the prompt, so the surface opens there; the miniature names the model without its provider.
    expect(html).toContain('data-pane="prompt"');
    expect(html).toContain('>ds41<');
    expect(html).toContain('Runs are autonomous.');
    expect(html).toContain('Open Rotaris without a prompt');
  });

  it('offers every registered theme in the project step, as one radio group with the running theme checked (clause 7)', () => {
    for (const v of [view(), view({ repository: true }), view({ path: '/data/rotaris/general-workspace', general: true })]) {
      const html = render(v);
      expect(html).toContain('data-pane="project"');
      expect(html).toContain('>Theme</h2>');
      const rows = [...html.matchAll(/<button[^>]*data-theme-option="([^"]+)"[^>]*>/g)];
      expect(rows.map((m) => m[1])).toEqual(THEMES.map((t) => t.name));
      for (const [row, name] of rows) {
        const theme = THEMES.find((t) => t.name === name)!;
        expect(row).toContain('role="radio"');
        expect(row).toContain(`aria-label="${theme.label}"`);
        expect(row).toContain(`aria-description="${theme.label} is a ${theme.dark ? 'dark' : 'light'} theme. ${theme.description}"`);
        // One Tab stop: the checked row; the arrow keys move within the group.
        expect(row).toContain(name === 'rotaris-dim' ? 'aria-checked="true"' : 'aria-checked="false"');
        expect(row).toContain(name === 'rotaris-dim' ? 'tabindex="0"' : 'tabindex="-1"');
      }
      expect(html).toContain('Settings › Appearance');
    }
  });

  it('checks the theme already stored, so an existing choice stands (clause 7)', () => {
    const html = render(view(), null, { ...THEME_PROPS, activeTheme: 'dusk-light' });
    expect(html).toMatch(/aria-checked="true"[^>]*data-theme-option="dusk-light"/);
    expect((html.match(/aria-checked="true"[^>]*data-theme-option=/g) ?? []).length).toBe(1);
  });

  it('asks for the theme in the project step alone: the model and prompt steps carry no theme group', () => {
    for (const v of [view({ chosen: true }), view({ chosen: true, authenticated: LOCAL })]) {
      const html = render(v);
      expect(html).not.toContain('data-theme-option');
      expect(html).not.toContain('>Theme</h2>');
    }
  });

  it('moves through the themes as a radio group does: round at either end, Home and End to the first and last', () => {
    const names = THEMES.map((t) => t.name);
    const first = names[0]!;
    const last = names[names.length - 1]!;
    expect(themeAfterKey(THEMES, first, 'ArrowDown')).toBe(names[1]);
    expect(themeAfterKey(THEMES, first, 'ArrowRight')).toBe(names[1]);
    expect(themeAfterKey(THEMES, first, 'ArrowUp')).toBe(last);
    expect(themeAfterKey(THEMES, first, 'ArrowLeft')).toBe(last);
    expect(themeAfterKey(THEMES, last, 'ArrowDown')).toBe(first);
    expect(themeAfterKey(THEMES, names[1]!, 'Home')).toBe(first);
    expect(themeAfterKey(THEMES, first, 'End')).toBe(last);
    expect(themeAfterKey(THEMES, first, 'Enter')).toBeNull();
    expect(themeAfterKey(THEMES, first, 'a')).toBeNull();
    expect(themeAfterKey([], first, 'ArrowDown')).toBeNull();
  });

  it('moves from the row that holds focus, not from the running theme a pending choice has not yet replaced', () => {
    const names = THEMES.map((t) => t.name);
    // The first press chose the second theme; main has not answered, so the running theme is still the first.
    const from = themeKeyOrigin(THEMES, names[1], names[0]!);
    expect(from).toBe(names[1]);
    expect(themeAfterKey(THEMES, from, 'ArrowDown')).toBe(names[2]);
    // Focus on no registered row: the running theme.
    expect(themeKeyOrigin(THEMES, undefined, names[0]!)).toBe(names[0]);
    expect(themeKeyOrigin(THEMES, 'retired-theme', names[0]!)).toBe(names[0]);
  });

  it('applies each explicit choice through the setter, the running theme included, and reports a refusal or a rejection', async () => {
    const asked: string[] = [];
    const setter = async (name: string) => { asked.push(name); return { ok: true as const }; };
    expect(await applyThemeChoice(setter, 'rotaris-dim')).toBeNull();
    expect(asked).toEqual(['rotaris-dim']);
    expect(await applyThemeChoice(async () => ({ ok: false as const, reason: 'The preference store refused the write.' }), 'nocturne')).toBe('The preference store refused the write.');
    expect(await applyThemeChoice(async () => { throw new Error('the bridge is gone'); }, 'nocturne')).toBe('the bridge is gone');
    expect(await applyThemeChoice(() => Promise.reject(new Error('')), 'nocturne')).toBe('The theme could not be applied.');
  });

  it('draws every length from a token or a relative unit, and every duration from a motion token', () => {
    const css = readFileSync(new URL('./first-run.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css.match(/\b\d+(?:\.\d+)?(?:px|pt|ms)\b/g)).toBeNull();
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|oklch\(|rgb\(/i);
    // REQ-SHELL-135: the resolved setting stops every animation of the surface, the stored choice read before the OS signal.
    expect(css).toContain(".first-run[data-motion='reduced']");
    expect(css).toContain(".first-run:not([data-motion='full'])");
  });
});
