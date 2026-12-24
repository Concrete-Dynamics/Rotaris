import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  CODE_INTELLIGENCE_SETUP_TASK_ID, EMPTY_INITIALIZATION_VIEW, EMPTY_RUN_REPORT,
  type InitializationStateView, type InitializationView, type McpSetupStatus, type McpSetupStep,
} from '@rotaris/contracts';
import {
  InitGrid, initGrid,
  INIT_LINK_AGAIN, INIT_LINK_FIRST, INIT_SETUP_LEDE, INIT_SETUP_NONE, INIT_SETUP_SOURCE, INIT_SETUP_TITLE, INIT_SETUP_UNREAD,
  INIT_TASKS_SOURCE, INIT_TASKS_TITLE,
} from './InitGrid.js';
import { findSettings } from './pages.js';

/**
 * PD-WORKSPACE-013 revision 2 — below the verdict, two named groups and a closed disclosure: this workspace's tasks from its
 * record, the last code-intelligence setup from the run host's status, and the language servers of REQ-MCP-118. No row
 * carries an action; the setup group's one link opens Settings › MCP servers and starts nothing.
 */
const TASK = CODE_INTELLIGENCE_SETUP_TASK_ID;
const LABELS = { [TASK]: 'Code intelligence project setup', 'other-task': 'Other task' };
const view = (over: Partial<InitializationView> = {}): InitializationView => ({ ...EMPTY_INITIALIZATION_VIEW, ...over });
const state = (over: Partial<InitializationView> = {}): InitializationStateView => ({
  view: view(over), labels: LABELS, descriptions: { [TASK]: "Index this project's symbols." }, report: EMPTY_RUN_REPORT, resolutionFailed: false, backgroundRun: false,
});
const step = (over: Partial<McpSetupStep> = {}): McpSetupStep => ({ id: 'create', label: 'Create the project', status: 'succeeded', detail: '', elapsedMs: 0, ...over });
const setup = (over: Partial<McpSetupStatus> = {}): McpSetupStatus => ({
  provisioning: {
    store: 'C:/Users/d/.local/share/rotaris/code-intelligence',
    servers: [
      { language: 'typescript', provisioner: 'npm', packages: [{ name: 'typescript', version: '5.9.3', source: 'https://registry.npmjs.org/typescript', license: 'Apache-2.0' }, { name: 'typescript-language-server', version: '5.1.3', source: 'https://registry.npmjs.org/typescript-language-server', license: 'MIT' }] },
      { language: 'python', provisioner: 'uvx', packages: [{ name: 'pyright', version: '1.1.403', source: 'https://pypi.org/project/pyright/', license: 'MIT' }] },
    ],
  },
  state: 'finished', steps: [step()], outcome: 'completed', message: '', containsCode: true, invocation: '', startedAt: '2026-12-22T10:00:00.000Z', applicable: true,
  ...over,
});
/** REQ-MCP-099: a status nothing has happened in yet — what a fresh process reads. */
const idle = (): McpSetupStatus => setup({ state: 'idle', steps: [step({ status: 'pending', elapsedMs: null })], outcome: null, startedAt: null });
const draw = (s: InitializationStateView, st: McpSetupStatus | null, onOpenMcpSetup: () => void = () => {}) =>
  renderToStaticMarkup(createElement(InitGrid, { state: s, setup: st, onOpenMcpSetup }));

/** The drawn tree's own elements, so a press can be taken on the control the component really draws. */
type Drawn = { readonly type: unknown; readonly props: Record<string, unknown> };
const isDrawn = (v: unknown): v is Drawn => typeof v === 'object' && v !== null && 'props' in (v as Record<string, unknown>) && 'type' in (v as Record<string, unknown>);
const elements = (node: unknown, out: Drawn[] = []): Drawn[] => {
  if (Array.isArray(node)) { for (const child of node) elements(child, out); return out; }
  if (!isDrawn(node)) return out;
  out.push(node);
  return elements(node.props['children'], out);
};

describe('Settings › Initialization below the verdict (PD-WORKSPACE-013 revision 2)', () => {
  it('two groups and their heads', () => {
    const html = draw(state({ pending: [TASK] }), setup());
    expect(html.match(/<h2[ >]/g)).toHaveLength(2);
    expect(html).toMatch(new RegExp(`<h2[^>]*id="init-tasks-title"[^>]*>${INIT_TASKS_TITLE().replace(/'/g, '&#x27;')}</h2>`));
    expect(html).toMatch(new RegExp(`<h2[^>]*id="init-setup-title"[^>]*>${INIT_SETUP_TITLE()}</h2>`));
    // Each group names its source once, in its head.
    expect(html.split(INIT_TASKS_SOURCE().replace(/'/g, '&#x27;'))).toHaveLength(2);
    expect(html.split(INIT_SETUP_SOURCE())).toHaveLength(2);
    expect(html).toContain('aria-labelledby="init-tasks-title"');
    expect(html).toContain('aria-labelledby="init-setup-title"');
    // The caveat's reason is an explanation, shown with the page's explain switch.
    expect(html).toContain(`class="settings__lede init-grid__lede">${INIT_SETUP_LEDE().replace(/'/g, '&#x27;')}</p>`);
  });

  it('one task row per id the record names, with its state word', () => {
    const model = initGrid(state({ pending: [TASK, 'other-task'], completed: ['done-task'], skipped: ['skipped-task'] }), null);
    expect(model.tasks.map((r) => [r.label, r.word])).toEqual([
      ['Code intelligence project setup', 'Pending'], ['Other task', 'Pending'], ['done-task', 'Completed'], ['skipped-task', 'Skipped'],
    ]);
    const running = initGrid(state({ running: true, pending: [TASK], completed: ['done-task'] }), null);
    expect(running.tasks.map((r) => r.word)).toEqual(['Running', 'Completed']);
    // A record that names no task draws no tasks group: the verdict already says nothing applies.
    expect(draw(state(), setup())).not.toContain(INIT_TASKS_TITLE().replace(/'/g, '&#x27;'));
  });

  it('no Where-from or Action column', () => {
    const html = draw(state({ pending: [TASK, 'other-task'] }), setup());
    for (const gone of ['Where from', 'Action', 'No command', 'Not recorded', 'init-grid-set-up-again', 'REQ-']) expect(html).not.toContain(gone);
    // Each group's table states two things a row holds: what it is and its state.
    const groups = html.slice(0, html.indexOf('<details'));
    expect(groups.match(/<th scope="col">/g)).toHaveLength(4);
    expect(groups).toContain('<th scope="col">Task</th><th scope="col">State</th>');
    expect(groups).toContain('<th scope="col">Step</th><th scope="col">State</th>');
    // The one control below the verdict is the link; no row carries one.
    expect(html.match(/<button/g)).toHaveLength(1);
  });

  it('the setup steps with their words and the elapsed time of each that ran to its end', () => {
    const model = initGrid(state(), setup({
      steps: [step({ elapsedMs: 1_200 }), step({ id: 'index', label: 'Index the project', status: 'failed', elapsedMs: 252_000, stopped: 'budget' }), step({ id: 'memory', label: 'Initialise the project memories', status: 'not-attempted', elapsedMs: null })],
    }));
    expect(model.steps?.map((r) => [r.label, r.word, r.time])).toEqual([
      ['Create the project', 'Done', '1.2 s'], ['Index the project', 'Failed', '252.0 s'], ['Initialise the project memories', 'Not attempted', ''],
    ]);
    const inFlight = initGrid(state(), setup({ state: 'running', steps: [step({ status: 'running', elapsedMs: null })] }));
    expect(inFlight.steps?.map((r) => [r.word, r.time])).toEqual([['Running', '']]);
  });

  it('Already exists for a marker-present skip', () => {
    const model = initGrid(state(), setup({ steps: [step({ status: 'succeeded', elapsedMs: 0, skipped: 'marker-present' }), step({ id: 'index', label: 'Index the project', status: 'skipped-no-code', elapsedMs: 0, skipped: 'no-code' })] }));
    expect(model.steps?.map((r) => [r.word, r.time])).toEqual([['Already exists', ''], ['Skipped', '']]);
  });

  it('the none-line when idle', () => {
    expect(initGrid(state(), idle()).steps).toEqual([]);
    const html = draw(state({ pending: [TASK] }), idle());
    expect(html).toContain(INIT_SETUP_NONE());
    expect(html).not.toContain('<th scope="col">Step</th>');
    // Before the status has been read, nothing is claimed about it.
    expect(initGrid(state(), null).steps).toBeNull();
    const unread = draw(state({ pending: [TASK] }), null);
    expect(unread).toContain(INIT_SETUP_UNREAD().replace(/'/g, '&#x27;'));
    expect(unread).not.toContain(INIT_SETUP_NONE());
    // A refused read is said, never read forever (review built-initialization-1, finding 2).
    const refused = renderToStaticMarkup(createElement(InitGrid, { state: state({ pending: [TASK] }), setup: null, setupError: 'The workspace service is not running', onOpenMcpSetup: () => {} }));
    expect(refused).toContain('The workspace service is not running');
    expect(refused).not.toContain(INIT_SETUP_UNREAD().replace(/'/g, '&#x27;'));
  });

  it('a running row looks as the running verdict does: the run dot, pulsing (review built-initialization-1, finding 3)', () => {
    expect(initGrid(state({ running: true, pending: [TASK] }), null).tasks.map((r) => r.dot)).toEqual(['run']);
    expect(initGrid(state(), setup({ state: 'running', steps: [step({ status: 'running', elapsedMs: null })] })).steps?.map((r) => r.dot)).toEqual(['run']);
    const html = draw(state({ running: true, pending: [TASK] }), setup({ state: 'running', steps: [step({ status: 'running', elapsedMs: null })] }));
    expect(html.match(/class="status-dot is-pulsing" data-state="run"/g)).toHaveLength(2);
    expect(html).not.toContain('data-state="wait"');
  });

  it('the link calls onOpenMcpSetup and sends nothing', () => {
    const onOpenMcpSetup = vi.fn();
    for (const [st, running, label] of [[setup(), false, INIT_LINK_AGAIN()], [setup({ state: 'running' }), true, INIT_LINK_AGAIN()], [idle(), false, INIT_LINK_FIRST()], [null, false, INIT_LINK_FIRST()]] as const) {
      const s = state({ running, pending: [TASK] });
      expect(initGrid(s, st).link).toBe(label);
      const links = elements(InitGrid({ state: s, setup: st, onOpenMcpSetup })).filter((e) => e.props['data-action'] === 'open-mcp-setup');
      expect(links).toHaveLength(1);
      // Never held: it starts nothing, so nothing under way stands in its way.
      expect(links[0]!.props['disabled']).toBeUndefined();
      (links[0]!.props['onClick'] as () => void)();
    }
    expect(onOpenMcpSetup).toHaveBeenCalledTimes(4);
    // It is handed one callback and no command: the setup's own start lives on MCP servers alone.
    expect(Object.keys({ state: state(), setup: null, onOpenMcpSetup } satisfies Parameters<typeof InitGrid>[0])).toEqual(['state', 'setup', 'onOpenMcpSetup']);
    // Find's "Set up again" reaches that card, not this page.
    expect(findSettings('Set up again')[0]).toEqual({ label: 'Set up again', page: 'mcp', target: '[data-mcp-setup]' });
  });

  it('language servers closed and with no runtime claim', () => {
    const html = draw(state({ pending: [TASK] }), setup());
    const fold = html.slice(html.indexOf('<details'), html.indexOf('</details>'));
    expect(fold).toContain('data-language-servers');
    expect(fold).not.toMatch(/<details[^>]*\bopen\b/);
    const summary = fold.slice(fold.indexOf('<summary'), fold.indexOf('</summary>'));
    expect(summary).toContain('Language servers');
    expect(summary).toContain('typescript, python');
    expect(summary).not.toContain('first use');
    expect(html).not.toContain('bundled runtime is installed');
    // REQ-MCP-118's content, whole: the moment, the store, each package with its version, licence, provisioner and source,
    // and the further language.
    expect(fold).toContain('C:/Users/d/.local/share/rotaris/code-intelligence');
    expect(fold).toContain('Nothing is downloaded before then');
    for (const text of ['typescript-language-server 5.1.3', 'Apache-2.0', 'uvx', 'https://pypi.org/project/pyright/', 'pyright 1.1.403']) expect(fold).toContain(text);
    expect(fold).toContain('<th scope="col">Language</th><th scope="col">Package</th><th scope="col">Licence</th><th scope="col">Fetched by</th><th scope="col">Source</th>');
    expect(fold).toContain('A further language the runtime supports obtains its server the same way and is not declared here.');
    // No state per language: no dot inside the disclosure.
    expect(fold).not.toContain('status-dot');
    // Nothing to disclose before the status names the declared servers.
    expect(draw(state({ pending: [TASK] }), null)).not.toContain('<details');
  });
});
