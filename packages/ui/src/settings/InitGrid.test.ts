import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  CODE_INTELLIGENCE_SETUP_TASK_ID, EMPTY_INITIALIZATION_VIEW, EMPTY_RUN_REPORT,
  type InitializationStateView, type InitializationView, type McpSetupStatus, type McpSetupStep,
} from '@rotaris/contracts';
import {
  InitGrid, InitGridSection, initGrid, pressInitGridAction,
  INIT_GRID_AGAIN_BASIS, INIT_GRID_LANGUAGE_ORIGIN, INIT_GRID_NO_ACTION, INIT_GRID_NO_STATE, INIT_GRID_RUNNING_REASON,
  INIT_GRID_STEP_ORIGIN, INIT_GRID_STEP_ORIGIN_NONE, INIT_GRID_TASK_ORIGIN, INIT_GRID_UNREAD_REASON,
} from './InitGrid.js';
import { MCP_SETUP_AGAIN_ACTION, MCP_SETUP_FIRST_ACTION } from './mcp-setup.js';

/**
 * PD-WORKSPACE-013 (R-152) — the readiness raster: every word of every row, from REQ-WORKSPACE-105's nine values
 * and the setup status, asserted without a window; then the one action it draws — its label by the state, the
 * condition it is held under, the press it carries and the refusal that press collects. The reading is pure
 * (`initGrid`) and the drawing takes the model and one message (`InitGridSection`, which holds no state), so the
 * assertions are about what the raster says and does and not about how React lays it out.
 */
const TASK = CODE_INTELLIGENCE_SETUP_TASK_ID;
const LABELS = { [TASK]: 'Code intelligence project setup', 'other-task': 'Other task' };
const DESCRIPTIONS = { [TASK]: "Index this project's symbols." };
const view = (over: Partial<InitializationView> = {}): InitializationView => ({ ...EMPTY_INITIALIZATION_VIEW, ...over });
const state = (over: Partial<InitializationView> = {}): InitializationStateView => ({
  view: view(over), labels: LABELS, descriptions: DESCRIPTIONS, report: EMPTY_RUN_REPORT, resolutionFailed: false, backgroundRun: false,
});
const step = (over: Partial<McpSetupStep> = {}): McpSetupStep => ({ id: 'create', label: 'Create the project', status: 'succeeded', detail: '', elapsedMs: 0, ...over });
const setup = (over: Partial<McpSetupStatus> = {}): McpSetupStatus => ({
  provisioning: {
    store: 'C:/Users/d/.local/share/rotaris/code-intelligence',
    servers: [{ language: 'typescript', provisioner: 'npm', packages: [{ name: 'typescript', version: '5.9.3', source: 'https://registry.npmjs.org/typescript', license: 'Apache-2.0' }] }],
  },
  state: 'finished', steps: [step()], outcome: 'completed', message: '', containsCode: true, invocation: '', startedAt: null, applicable: true,
  ...over,
});
/** REQ-MCP-099: a status nothing has happened in yet — what every surface reads before the first run. */
const untouched = (): McpSetupStatus => setup({ state: 'idle', steps: [step({ id: 'create', label: 'Create the project', status: 'pending', elapsedMs: null })], outcome: null, startedAt: null });
const rowsOf = (model: ReturnType<typeof initGrid>, title: string) => model.groups.find((g) => g.title === title)?.rows ?? [];
const row = (model: ReturnType<typeof initGrid>, key: string) => model.groups.flatMap((g) => g.rows).find((r) => r.key === key)!;
const draw = (model: ReturnType<typeof initGrid>, message: string | null = null, onPress: () => void = () => {}) =>
  renderToStaticMarkup(createElement(InitGridSection, { model, message, onPress }));

/** The drawn tree's own elements, so a press can be taken on the button the raster really draws. */
type Drawn = { readonly type: unknown; readonly props: Record<string, unknown> };
const isDrawn = (v: unknown): v is Drawn => typeof v === 'object' && v !== null && 'props' in (v as Record<string, unknown>) && 'type' in (v as Record<string, unknown>);
const elements = (node: unknown, out: Drawn[] = []): Drawn[] => {
  if (Array.isArray(node)) { for (const child of node) elements(child, out); return out; }
  if (!isDrawn(node)) return out;
  out.push(node);
  return elements(node.props['children'], out);
};

describe('the Settings › Initialization readiness raster', () => {
  it('draws nothing at all when neither the record nor the setup names a unit', () => {
    const model = initGrid(state(), null);
    expect(model.rows).toBe(0);
    expect(model.groups).toEqual([]);
  });

  it('draws one row per task id the record names, under its label, with its own state word', () => {
    const model = initGrid(state({ pending: [TASK, 'other-task'], completed: ['done-task'], skipped: ['skipped-task'] }), null);
    const tasks = rowsOf(model, 'Project initialization');
    expect(tasks.map((r) => r.unit)).toEqual(['Code intelligence project setup', 'Other task', 'done-task', 'skipped-task']);
    expect(tasks.map((r) => r.state)).toEqual(['Pending', 'Pending', 'Completed', 'Skipped']);
    expect(tasks.map((r) => r.origin)).toEqual([INIT_GRID_TASK_ORIGIN, INIT_GRID_TASK_ORIGIN, INIT_GRID_TASK_ORIGIN, INIT_GRID_TASK_ORIGIN]);
    // REQ-WORKSPACE-105: an id no registered task claims shows as itself, and its description is empty.
    expect(tasks[1]!.note).toBe('');
    expect(tasks[0]!.note).toBe("Index this project's symbols.");
  });

  it('reads a task the record still owes as running while a run is under way', () => {
    const model = initGrid(state({ running: true, pending: [TASK], completed: ['done-task'] }), null);
    expect(row(model, `task:${TASK}`).state).toBe('Running');
    // What the record already resolved keeps its own word: a run under way does not un-finish it.
    expect(row(model, 'task:done-task').state).toBe('Completed');
  });

  it('carries exactly one row action, and names it for what it does', () => {
    const model = initGrid(state({ pending: [TASK, 'other-task'] }), setup());
    expect(model.groups.flatMap((g) => g.rows).filter((r) => r.actionLabel !== '').map((r) => r.key)).toEqual([`task:${TASK}`]);
    // PD-WORKSPACE-013: the status records a run, so the press is the restart.
    expect(row(model, `task:${TASK}`).actionLabel).toBe(MCP_SETUP_AGAIN_ACTION);
    expect(row(model, 'task:other-task').actionLabel).toBe('');
    expect(row(model, `task:${TASK}`).actionReason).toBe('');
    // PD-WORKSPACE-013: the status that carries the restart is the run host's — one slot for the process, naming no
    // workspace — so the restart states its basis beside the label, and the first-run label states none.
    expect(row(model, `task:${TASK}`).actionBasis).toBe(INIT_GRID_AGAIN_BASIS);
    // The same press before the status records a run keeps the application's own first-run words (Settings › MCP servers').
    const fresh = initGrid(state({ pending: [TASK] }), untouched());
    expect(row(fresh, `task:${TASK}`).actionLabel).toBe(MCP_SETUP_FIRST_ACTION);
    expect(row(fresh, `task:${TASK}`).actionBasis).toBe('');
  });

  it('holds that action while the initialization run or the setup itself is under way, and says why in its own words', () => {
    expect(row(initGrid(state({ running: true, pending: [TASK] }), setup()), `task:${TASK}`).actionReason).toBe(INIT_GRID_RUNNING_REASON);
    expect(row(initGrid(state({ pending: [TASK] }), setup({ state: 'running' })), `task:${TASK}`).actionReason).toBe(INIT_GRID_RUNNING_REASON);
    // PD-WORKSPACE-013 / REQ-NOTIFY-008: the condition names both, and it is not the card's own sentence.
    expect(INIT_GRID_RUNNING_REASON).not.toBe('A setup run is already under way.');
  });

  it('states the three steps of the setup as the status reports them, with the elapsed time of each that ran', () => {
    const model = initGrid(state(), setup({
      steps: [step({ elapsedMs: 1_200 }), step({ id: 'index', label: 'Index the project', status: 'failed', elapsedMs: 252_000, stopped: 'budget' }), step({ id: 'memory', label: 'Seed project memories', status: 'not-attempted', elapsedMs: null })],
    }));
    const steps = rowsOf(model, 'Code intelligence setup');
    expect(steps.map((r) => r.state)).toEqual(['Done', 'Failed', 'Not attempted']);
    // REQ-MCP-099 / PD-WORKSPACE-013: a duration is stated for every step that ran to its end — the failed one
    // included, since it ran too — and for no step that never started.
    expect(steps.map((r) => r.measure)).toEqual(['1.2 s', '252.0 s', '']);
    // PD-WORKSPACE-013: a step still in flight states no time, because the status records a step's time only with its
    // outcome — the running case is one the status never carries a duration for.
    const inFlight = rowsOf(initGrid(state(), setup({ state: 'running', steps: [step({ status: 'running', elapsedMs: null })] })), 'Code intelligence setup')[0]!;
    expect(inFlight.state).toBe('Running');
    expect(inFlight.measure).toBe('');
    expect(steps.map((r) => r.origin)).toEqual([INIT_GRID_STEP_ORIGIN, INIT_GRID_STEP_ORIGIN, INIT_GRID_STEP_ORIGIN]);
    expect(steps.map((r) => r.actionLabel)).toEqual(['', '', '']);
    // REQ-MCP-099: a step stopped on its budget says so, and no step of the setup carries an action of its own.
    expect(steps[1]!.note).toBe('Stopped when its own time budget ran out.');
  });

  it('prints no duration for a step that never started, and says the creation step never overwrites', () => {
    const kept = rowsOf(initGrid(state(), setup({ steps: [step({ status: 'skipped-no-code', skipped: 'marker-present' })] })), 'Code intelligence setup')[0]!;
    expect(kept.note).toBe('The project file is already there, so nothing was overwritten (REQ-MCP-099).');
    expect(kept.measure).toBe('');
    const skipped = rowsOf(initGrid(state(), setup({ steps: [step({ status: 'skipped-no-code', elapsedMs: 4_000 })] })), 'Code intelligence setup')[0]!;
    expect(skipped.measure).toBe('');
    const plain = rowsOf(initGrid(state(), setup()), 'Code intelligence setup')[0]!;
    expect(plain.note).toBe('Creating the project never overwrites one already in place (REQ-MCP-099), so this row carries no action.');
  });

  it('names where a step came from only once a setup has run, and says the empty state before that', () => {
    expect(rowsOf(initGrid(state(), untouched()), 'Code intelligence setup').map((r) => r.origin)).toEqual([INIT_GRID_STEP_ORIGIN_NONE]);
    expect(rowsOf(initGrid(state(), setup()), 'Code intelligence setup').map((r) => r.origin)).toEqual([INIT_GRID_STEP_ORIGIN]);
  });

  it('states the whole of REQ-MCP-118\'s disclosure on a language row: packages, licences, sources and provisioner', () => {
    const model = initGrid(state(), setup());
    const servers = rowsOf(model, 'Language servers');
    expect(servers).toHaveLength(1);
    expect(servers[0]!.unit).toBe('typescript');
    expect(servers[0]!.state).toBe('');
    expect(servers[0]!.dot).toBeNull();
    expect(servers[0]!.measure).toBe('');
    expect(servers[0]!.origin).toBe(INIT_GRID_LANGUAGE_ORIGIN);
    expect(servers[0]!.actionLabel).toBe('');
    expect(servers[0]!.note).toBe('typescript 5.9.3 (licence Apache-2.0; from https://registry.npmjs.org/typescript); fetched by npm.');
    expect(model.groups.find((g) => g.title === 'Language servers')!.note).toContain('C:/Users/d/.local/share/rotaris/code-intelligence');
    // REQ-MCP-118 / PD-WORKSPACE-013: the disclosure is not the declared list alone — the one further language, which
    // comes by the same way and is not declared, is stated with the group as Settings › MCP servers states it; a raster that
    // left it out would draw a half-copy of the text it claims to state whole.
    expect(model.groups.find((g) => g.title === 'Language servers')!.note)
      .toContain('A further language the runtime supports obtains its server the same way at first use and is not declared here.');
  });

  it('draws no language-server group when there is no setup status to read one from', () => {
    const model = initGrid(state({ pending: [TASK] }), null);
    expect(model.groups.map((g) => g.title)).toEqual(['Project initialization']);
  });

  it('draws one mark on the language rows and no state dot, and one action button for the whole raster', () => {
    const markup = renderToStaticMarkup(createElement(InitGrid, { state: state({ pending: [TASK] }), setup: setup(), onSetUpAgain: async () => ({ ok: true as const }) }));
    expect(markup).toContain('data-init-grid-rows="3"');
    expect(markup.split('data-action="init-grid-set-up-again"')).toHaveLength(2);
    expect(markup).toContain(MCP_SETUP_AGAIN_ACTION);
    // PD-WORKSPACE-013: the restart's basis is drawn with the label — the run host's status, which names no workspace.
    expect(markup).toContain(`title="${INIT_GRID_AGAIN_BASIS}"`);
    // REQ-MCP-118: the two state dots are the task's and the step's; the language row draws none.
    expect(markup.split('status-dot')).toHaveLength(3);
    expect(markup).toContain('data-init-grid-row="language:typescript"');
    // PD-WORKSPACE-013: each absence is carried by its own words, in its own cell and announced — no mark that means
    // two things, and no cell whose sense stands only in the lede or a group's note.
    expect(markup).toContain(`class="init-grid__none" data-init-grid-none="state">${INIT_GRID_NO_STATE}</span>`);
    expect(markup).toContain(`class="init-grid__none" data-init-grid-none="action">${INIT_GRID_NO_ACTION}</span>`);
    expect(markup).not.toContain('aria-hidden="true">—');
  });

  it('holds the button it draws when the record says a run is under way, with the condition as its title', () => {
    const markup = renderToStaticMarkup(createElement(InitGrid, { state: state({ running: true, pending: [TASK] }), setup: setup(), onSetUpAgain: async () => ({ ok: true as const }) }));
    expect(markup).toContain('data-action="init-grid-set-up-again"');
    expect(markup).toContain(`title="${INIT_GRID_RUNNING_REASON}"`);
    expect(markup).toContain('disabled');
  });

  it('draws the one action with an open task and no setup status read, held, and claims no run', () => {
    const model = initGrid(state({ pending: [TASK] }), null);
    const task = row(model, `task:${TASK}`);
    expect(model.groups.map((g) => g.title)).toEqual(['Project initialization']);
    expect(task.state).toBe('Pending');
    expect(task.actionLabel).toBe(MCP_SETUP_FIRST_ACTION);
    expect(task.actionReason).toBe(INIT_GRID_UNREAD_REASON);
    const markup = renderToStaticMarkup(createElement(InitGrid, { state: state({ pending: [TASK] }), setup: null, onSetUpAgain: async () => ({ ok: true as const }) }));
    expect(markup).toContain(MCP_SETUP_FIRST_ACTION);
    expect(markup).not.toContain(MCP_SETUP_AGAIN_ACTION);
    // React escapes the apostrophe in the attribute value; the condition stated is the raster's own sentence.
    expect(markup).toContain(`title="${INIT_GRID_UNREAD_REASON.replace(/'/g, '&#x27;')}"`);
    expect(markup).toContain('disabled');
  });

  it('presses the button it draws, exactly once, and shows a refusal where the button stood', async () => {
    const model = initGrid(state({ pending: [TASK] }), setup());
    const onPress = vi.fn();
    const button = elements(InitGridSection({ model, message: null, onPress })).find((e) => e.props['data-action'] === 'init-grid-set-up-again');
    expect(button).toBeDefined();
    (button!.props['onClick'] as () => void)();
    expect(onPress).toHaveBeenCalledTimes(1);
    // REQ-NOTIFY-008: the refusal is drawn as the failed action's own alert, carrying the run host's words.
    const refused = draw(model, 'The code-intelligence setup is already running for this workspace.');
    expect(refused).toContain('role="alert"');
    expect(refused).toContain('data-init-grid-refused');
    expect(refused).toContain('The code-intelligence setup is already running for this workspace.');
    expect(draw(model)).not.toContain('data-init-grid-refused');
  });

  it('hands the press on once and turns its answer into the sentence the reader sees', async () => {
    const refusal = 'The code-intelligence setup is already running for this workspace; wait for it to finish or cancel it first.';
    const refused = vi.fn(async () => ({ ok: false as const, message: refusal }));
    await expect(pressInitGridAction(refused)).resolves.toBe(refusal);
    expect(refused).toHaveBeenCalledTimes(1);
    const landed = vi.fn(async () => ({ ok: true as const }));
    await expect(pressInitGridAction(landed)).resolves.toBeNull();
    expect(landed).toHaveBeenCalledTimes(1);
  });
});
