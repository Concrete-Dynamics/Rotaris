import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as React from 'react';
import {
  CODE_INTELLIGENCE_SETUP_TASK_ID, EMPTY_INITIALIZATION_VIEW, EMPTY_RUN_REPORT,
  type InitializationStateView, type InitializationView, type McpSetupStatus,
} from '@rotaris/contracts';
import type { ProjectInitSettingsProps } from './ProjectSettings.js';

/**
 * PD-WORKSPACE-013 revision 2 — the stateful Settings › Initialization page, driven without a window (the independent review
 * built-initialization-1, findings 1, 2 and 5). The repo mounts no DOM under a test environment, so this file uses the seams
 * `instructions-flow.test.ts` and `confirm-dismissal.test.ts` opened: the JSX runtime records every element a draw builds, so
 * a control is found by its `data-action` and its own handler called; `useState` and `useRef` are cells that survive across
 * draws; and `useEffect` bodies are collected and run as a commit would run them.
 */
const harness = vi.hoisted(() => {
  const elements: { props: Record<string, unknown> }[] = [];
  const cells: { initialised: boolean; value: unknown }[] = [];
  const effects: (() => unknown)[] = [];
  const record = (fn: unknown) => (type: unknown, props: Record<string, unknown> | null, ...rest: unknown[]) => {
    elements.push({ props: props ?? {} });
    return (fn as (...args: unknown[]) => unknown)(type, props, ...rest);
  };
  return { elements, cells, effects, cursor: 0, record };
});
vi.mock('react/jsx-runtime', async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  return { ...real, jsx: harness.record(real['jsx']), jsxs: harness.record(real['jsxs']) };
});
vi.mock('react/jsx-dev-runtime', async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  return { ...real, jsxDEV: harness.record(real['jsxDEV']) };
});
vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof React>();
  const cell = (init: unknown) => {
    const found = (harness.cells[harness.cursor] ??= { initialised: false, value: undefined });
    harness.cursor += 1;
    if (!found.initialised) { found.value = typeof init === 'function' ? (init as () => unknown)() : init; found.initialised = true; }
    return found;
  };
  return {
    ...real,
    useState: (init: unknown) => {
      const found = cell(init);
      return [found.value, (v: unknown) => { found.value = typeof v === 'function' ? (v as (p: unknown) => unknown)(found.value) : v; }] as const;
    },
    useRef: (init: unknown) => {
      const found = cell(() => ({ current: init }));
      return found.value;
    },
    useEffect: (body: () => unknown) => { harness.effects.push(body); },
  };
});
const { ProjectInitSettings } = await import('./ProjectSettings.js');

beforeEach(() => { harness.elements.length = 0; harness.cells.length = 0; harness.cursor = 0; harness.effects.length = 0; });

const LABELS = { [CODE_INTELLIGENCE_SETUP_TASK_ID]: 'Code intelligence project setup' };
const state = (over: Partial<InitializationView> = {}, resolutionFailed = false): InitializationStateView => ({
  view: { ...EMPTY_INITIALIZATION_VIEW, ...over }, labels: LABELS, descriptions: {}, report: EMPTY_RUN_REPORT, resolutionFailed, backgroundRun: false,
});
const PENDING = { pending: [CODE_INTELLIGENCE_SETUP_TASK_ID] };
type Answer = { readonly ok: true } | { readonly ok: false; readonly message: string };
const props = (over: Partial<ProjectInitSettingsProps> = {}): ProjectInitSettingsProps => ({
  state: state(PENDING), error: null, setup: null, setupError: null,
  onInitialize: async (): Promise<Answer> => ({ ok: true }), onRefresh: async (): Promise<Answer> => ({ ok: true }), onCheckAgain: async (): Promise<Answer> => ({ ok: true }),
  onOpenMcpSetup: () => undefined,
  ...over,
});

/** One draw, then the effects a commit runs. */
function draw(p: ProjectInitSettingsProps): { html: string; press: (action: string, event?: unknown) => void; button: (action: string) => string } {
  harness.elements.length = 0; harness.cursor = 0; harness.effects.length = 0;
  const html = renderToStaticMarkup(createElement(ProjectInitSettings, p));
  for (const body of harness.effects) body();
  return {
    html,
    press: (action, event) => { (harness.elements.find((e) => e.props['data-action'] === action)!.props['onClick'] as (e: unknown) => void)(event ?? { currentTarget: null }); },
    button: (action) => html.match(new RegExp(`<button[^>]*data-action="${action}"[^>]*>[\\s\\S]*?</button>`))?.[0] ?? '',
  };
}
const settle = async (): Promise<void> => { for (let i = 0; i < 10; i += 1) await Promise.resolve(); };

describe('Settings › Initialization as the person uses it (PD-WORKSPACE-013 revision 2, review built-initialization-1)', () => {
  it('a refused Refresh or Check again says why in the line the page already has', async () => {
    const refused = props({ state: state(PENDING, true), onRefresh: async () => ({ ok: false, message: 'Open a workspace first.' }), onCheckAgain: async () => ({ ok: false, message: 'The resolver did not answer.' }) });
    draw(refused).press('init-refresh');
    await settle();
    expect(draw(refused).html).toContain('data-init-refused="true">Open a workspace first.</p>');
    draw(refused).press('init-check-again');
    await settle();
    const after = draw(refused).html;
    expect(after).toContain('data-init-refused="true">The resolver did not answer.</p>');
    expect(after).not.toContain('Open a workspace first.');
  });

  it('Refresh says Reading… and takes no second press while it reads, and stays focusable', async () => {
    let answer: (a: Answer) => void = () => undefined;
    const onRefresh = vi.fn(() => new Promise<Answer>((resolve) => { answer = resolve; }));
    const p = props({ onRefresh });
    draw(p).press('init-refresh');
    const reading = draw(p);
    expect(reading.button('init-refresh')).toContain('Reading…');
    expect(reading.button('init-refresh')).toContain('aria-disabled="true"');
    expect(reading.button('init-refresh')).not.toMatch(/ disabled=""/);
    reading.press('init-refresh');
    expect(onRefresh).toHaveBeenCalledTimes(1);
    answer({ ok: true });
    await settle();
    expect(draw(p).button('init-refresh')).toContain('Refresh');
    expect(draw(p).button('init-refresh')).not.toContain('aria-disabled');
  });

  it('a held Initialize keeps the focus: it is held with aria-disabled, never disabled, and a press on it does nothing', async () => {
    const onInitialize = vi.fn(async (): Promise<Answer> => ({ ok: true }));
    for (const s of [state({ running: true, ...PENDING }), state({ completed: [CODE_INTELLIGENCE_SETUP_TASK_ID] })]) {
      const held = draw(props({ state: s, onInitialize }));
      expect(held.button('init-run')).toContain('aria-disabled="true"');
      expect(held.button('init-run')).not.toMatch(/ disabled=""/);
      held.press('init-run');
    }
    await settle();
    expect(onInitialize).not.toHaveBeenCalled();
  });

  it('when Check again leaves the page, the focus goes to the main control, never to the document', async () => {
    const focused: string[] = [];
    const body = {};
    const run = { focus: () => { focused.push('init-run'); } };
    const doc = { body, activeElement: body as unknown, querySelector: (selector: string) => (selector.includes('init-run') ? run : null) };
    const checkButton = { isConnected: true, ownerDocument: doc };
    const failed = props({ state: state(PENDING, true) });
    draw(failed).press('init-check-again', { currentTarget: checkButton });
    await settle();
    // Main answered: the resolution is no longer failed, and the button that held the focus is gone.
    checkButton.isConnected = false;
    draw(props({ state: state(PENDING, false) }));
    expect(focused).toEqual(['init-run']);
    // Focus the person moved elsewhere is left where it is.
    focused.length = 0;
    const elsewhere = { isConnected: true, ownerDocument: { ...doc, activeElement: {} } };
    draw(props({ state: state(PENDING, true) })).press('init-check-again', { currentTarget: elsewhere });
    await settle();
    elsewhere.isConnected = false;
    draw(props({ state: state(PENDING, false) }));
    expect(focused).toEqual([]);
  });

  it('while the record is read, or when its read is refused, the page says that and nothing else', () => {
    const reading = draw(props({ state: null })).html;
    expect(reading).toContain('Reading…');
    expect(reading).not.toContain('data-project-init');
    const refused = draw(props({ state: null, error: 'Open a workspace before reading its initialization' })).html;
    expect(refused).toContain('Open a workspace before reading its initialization');
    expect(refused).not.toContain('Reading…');
    expect(refused).not.toContain('data-project-init');
  });

  it('a refused read of the setup\'s status is said in its group, not read forever', () => {
    const setupRefused = draw(props({ setup: null as McpSetupStatus | null, setupError: 'The workspace service is not running' })).html;
    expect(setupRefused).toContain('The workspace service is not running');
    expect(setupRefused).not.toContain('Reading the setup&#x27;s status…');
  });
});
