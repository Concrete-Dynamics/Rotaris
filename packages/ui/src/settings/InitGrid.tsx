import type { InitializationStateView, InitializationView, McpProvisioning, McpSetupStatus, McpSetupStep } from '@rotaris/contracts';
import { Button as DesignButton, StatusDot, Table as DesignTable, type StatusDotState } from '../design-system/index.js';
import { setupHasRun, stepElapsed } from './mcp-setup.js';

/**
 * PD-WORKSPACE-013 revision 2 — what Settings › Initialization draws below REQ-WORKSPACE-114's verdict: two named groups and
 * a closed disclosure, each from one source, named once in its head.
 *  · *This workspace's tasks* — one row per task id the persisted record names (REQ-WORKSPACE-078, REQ-WORKSPACE-105).
 *  · *Last code-intelligence setup* — the three steps of the run host's setup status (REQ-MCP-099). That status is one slot
 *    for the process, not persisted, and names no workspace, so the head marks it as possibly another workspace's.
 *  · *Language servers* — REQ-MCP-118's disclosure, closed, with no state per language, since none is recorded.
 * No row carries an action. The setup group's one link opens Settings › MCP servers at its code-intelligence card, where the
 * setup's start, cancel and holds live; it starts nothing, so nothing holds it.
 */
export const INIT_TASKS_TITLE = "This workspace's tasks";
export const INIT_TASKS_SOURCE = "From this workspace's initialization record";
export const INIT_SETUP_TITLE = 'Last code-intelligence setup';
export const INIT_SETUP_SOURCE = 'May be from another workspace';
export const INIT_SETUP_LEDE = "Rotaris keeps one report of the last code-intelligence setup while it runs. The report does not say which workspace started it, so with two workspaces open it can be the other one's.";
export const INIT_SETUP_NONE = 'No setup has run since Rotaris started.';
export const INIT_SETUP_UNREAD = "Reading the setup's status…";
/** The link's words follow the status, as MCP servers' own button does (`mcp-setup.ts`): "again" only once a setup has run. */
export const INIT_LINK_AGAIN = 'Set up again on MCP servers';
export const INIT_LINK_FIRST = 'Set up on MCP servers';

export interface InitGridRow {
  readonly key: string;
  readonly label: string;
  readonly word: string;
  readonly dot: StatusDotState;
  /** A step's elapsed time once it ran to its end, '' otherwise (REQ-MCP-099). */
  readonly time: string;
}

export interface InitGridModel {
  readonly tasks: readonly InitGridRow[];
  /** null until the setup status has been read; empty while it records no run. */
  readonly steps: readonly InitGridRow[] | null;
  readonly link: string;
  /** REQ-MCP-118's declared servers, null until the status that carries them has been read. */
  readonly provisioning: McpProvisioning | null;
}

/** REQ-WORKSPACE-105: the ids the record names, each once, in the order the four collections are read. */
function idsOf(view: InitializationView): readonly string[] {
  return [...new Set([...view.pending, ...view.consentPending, ...view.completed, ...view.skipped])];
}

/** REQ-WORKSPACE-114 at one row: a task the record still owes reads as running while a run is under way. */
function taskState(view: InitializationView, id: string): { readonly word: string; readonly dot: StatusDotState } {
  if (view.completed.includes(id)) return { word: 'Completed', dot: 'done' };
  if (view.skipped.includes(id)) return { word: 'Skipped', dot: 'idle' };
  return view.running ? { word: 'Running', dot: 'run' } : { word: 'Pending', dot: 'idle' };
}

/** REQ-MCP-099: a step's own closed vocabulary, in words. */
const STEP_STATE: Readonly<Record<McpSetupStep['status'], { readonly word: string; readonly dot: StatusDotState }>> = {
  pending: { word: 'Not run yet', dot: 'idle' },
  running: { word: 'Running', dot: 'run' },
  succeeded: { word: 'Done', dot: 'done' },
  failed: { word: 'Failed', dot: 'fail' },
  'skipped-no-code': { word: 'Skipped', dot: 'idle' },
  'not-attempted': { word: 'Not attempted', dot: 'idle' },
};

/** REQ-MCP-099: creation never overwrites a project already in place, and the step says so in one word. */
function stepState(step: McpSetupStep): { readonly word: string; readonly dot: StatusDotState } {
  return step.skipped === 'marker-present' ? { word: 'Already exists', dot: 'done' } : STEP_STATE[step.status];
}

/** Everything below the verdict, from REQ-WORKSPACE-105's nine values and the setup status, and from nothing else. */
export function initGrid(state: InitializationStateView, setup: McpSetupStatus | null): InitGridModel {
  const view = state.view;
  return {
    tasks: idsOf(view).map((id) => ({ key: `task:${id}`, label: state.labels[id] ?? id, ...taskState(view, id), time: '' })),
    steps: setup === null ? null : !setupHasRun(setup) ? [] : setup.steps.map((step) => ({ key: `step:${step.id}`, label: step.label, ...stepState(step), time: stepElapsed(step) })),
    link: setupHasRun(setup) ? INIT_LINK_AGAIN : INIT_LINK_FIRST,
    provisioning: setup === null ? null : setup.provisioning,
  };
}

export interface InitGridProps {
  readonly state: InitializationStateView;
  readonly setup: McpSetupStatus | null;
  /** The refusal the setup's status read met, null while there is none: said in its group, never read forever. */
  readonly setupError?: string | null | undefined;
  /** Opens Settings › MCP servers at the code-intelligence card; it starts nothing. */
  readonly onOpenMcpSetup: () => void;
}

const rowsOf = (rows: readonly InitGridRow[], unit: string) => (
  <DesignTable className="init-grid__table">
    <thead className="visually-hidden"><tr><th scope="col">{unit}</th><th scope="col">State</th></tr></thead>
    <tbody>
      {rows.map((row) => (
        <tr key={row.key} data-init-grid-row={row.key}>
          <td>{row.label}</td>
          <td><span className="init-grid__state"><StatusDot state={row.dot} pulse={row.dot === 'run'} />{row.word}{row.time === '' ? null : <span className="init-grid__time">{row.time}</span>}</span></td>
        </tr>
      ))}
    </tbody>
  </DesignTable>
);

export function InitGrid({ state, setup, setupError = null, onOpenMcpSetup }: InitGridProps) {
  const model = initGrid(state, setup);
  const languages = model.provisioning;
  return (
    <>
      {model.tasks.length === 0 ? null : (
        <section className="init-grid" aria-labelledby="init-tasks-title" data-init-record>
          <div className="init-grid__head">
            <h2 className="init-grid__title" id="init-tasks-title">{INIT_TASKS_TITLE}</h2>
            <span className="init-grid__meta">{INIT_TASKS_SOURCE}</span>
          </div>
          {rowsOf(model.tasks, 'Task')}
        </section>
      )}
      <section className="init-grid" aria-labelledby="init-setup-title" data-init-grid>
        <div className="init-grid__head">
          <h2 className="init-grid__title" id="init-setup-title">{INIT_SETUP_TITLE}</h2>
          <span className="init-grid__meta">{INIT_SETUP_SOURCE}</span>
          <DesignButton type="button" className="btn btn-link btn-compact init-grid__link" onClick={onOpenMcpSetup} data-action="open-mcp-setup">
            {model.link}<i className="ph ph-arrow-right" aria-hidden="true" />
          </DesignButton>
        </div>
        <p className="settings__lede init-grid__lede">{INIT_SETUP_LEDE}</p>
        {model.steps === null ? <p className="init-grid__none" role="status">{setupError ?? INIT_SETUP_UNREAD}</p>
          : model.steps.length === 0 ? <p className="init-grid__none">{INIT_SETUP_NONE}</p>
          : rowsOf(model.steps, 'Step')}
      </section>
      {languages === null ? null : (
        <details className="init-grid__fold" data-language-servers>
          <summary>
            <span className="init-grid__title"><i className="ph ph-caret-right" aria-hidden="true" />Language servers</span>
            <span className="init-grid__meta">{languages.servers.map((s) => s.language).join(', ')}</span>
          </summary>
          <div className="init-grid__fold-body">
            {/* REQ-MCP-118's content; the installation of the runtime is not something this page reads, so it claims none. */}
            <p className="init-grid__text">
              At a language's first symbol access, the code-intelligence runtime downloads that language's server into{' '}
              <span className="mono" data-language-server-store>{languages.store}</span>. Nothing is downloaded before then, and Rotaris records no state per language.
            </p>
            <DesignTable className="init-grid__table init-grid__packages" aria-label="Declared language servers">
              <thead><tr><th scope="col">Language</th><th scope="col">Package</th><th scope="col">Licence</th><th scope="col">Fetched by</th><th scope="col">Source</th></tr></thead>
              <tbody>
                {languages.servers.flatMap((server) => server.packages.map((pack, i) => (
                  <tr key={`${server.language}/${pack.name}`} data-language-server={pack.name} data-language={server.language}>
                    {i === 0 ? <td rowSpan={server.packages.length}>{server.language}</td> : null}
                    <td className="mono">{pack.name} {pack.version}</td>
                    <td>{pack.license}</td>
                    <td>{server.provisioner}</td>
                    <td className="mono init-grid__source">{pack.source}</td>
                  </tr>
                )))}
              </tbody>
            </DesignTable>
            <p className="init-grid__text">A further language the runtime supports obtains its server the same way and is not declared here.</p>
          </div>
        </details>
      )}
    </>
  );
}
