import type { InitializationStateView, InitializationView, McpProvisioning, McpSetupStatus, McpSetupStep } from '@rotaris/contracts';
import { CODE_INTELLIGENCE_SETUP_TASK_ID } from '@rotaris/contracts';
import { Fragment, useState } from 'react';
import { Button as DesignButton, StatusDot, Table as DesignTable, type StatusDotState } from '../design-system/index.js';
import { setUpActionLabel, setupHasRun, stepElapsed } from './mcp-setup.js';

/**
 * PD-WORKSPACE-013 (R-152) — the **readiness raster** of Settings › Initialization: the same workspace's setup
 * read as one ruled table, drawn BESIDE REQ-WORKSPACE-114's card and never in its place. The card answers "what
 * does this workspace most need from me"; the raster answers "which unit stands how, and on which of them can a
 * hand move something".
 *
 * **What is drawn, and where it comes from.** Three groups, each with its own source, and nothing else:
 *  · *Project initialization* — one row per task id this workspace's record names, from REQ-WORKSPACE-105's nine
 *    values exactly as `projectInitCard` reads them (the persisted `initialization:` section of
 *    `<workspace>/.rotaris/agents.yaml`, REQ-WORKSPACE-078).
 *  · *Code intelligence setup* — the three steps of the one setup this build runs, from the setup status
 *    `mcp.setup` answers with, which is also what Settings › MCP servers draws in full (REQ-MCP-099; the machine-setup
 *    half of REQ-MCP-112 is not built and is drawn nowhere).
 *  · *Language servers* — the declared servers of REQ-MCP-118's disclosure, from the same status' `provisioning`,
 *    with the content that disclosure fixes: the packages by name, version, licence identifier and source, the
 *    provisioner, and the one further language that comes by the same way and is not declared. The raster is a second
 *    reading of the same fact and states it whole, exactly as Settings › MCP servers does — a half-copy would be a claim
 *    about a disclosure it left out.
 *
 * **An action only where this build has a command**, and it is named by what it does. Exactly one row carries a
 * step — the one task `mcp.setup` performs — and its label follows the status: "Set up again" once the status records
 * a run, and the application's own first-run words (`mcp-setup.ts`) before that, because a label may not report a run
 * that never happened. That status is the run host's own, one slot for the process and not persisted, and it does not
 * name the workspace it ran for: so the label states its own basis where it is drawn, and no cell here reads the status
 * as a fact of this workspace's record. `initialization.start` is not reached from here: REQ-WORKSPACE-113 fixes
 * its two surfaces and their one dialog, and this raster adds no third route to it. Every other row states in
 * words why it carries none:
 *  · the three steps have no command of their own — the setup runs all three or none;
 *  · the creation step never overwrites a project file already in place (REQ-MCP-099), so no action on that row
 *    could mean anything but an overwrite;
 *  · a language's server arrives at that language's first symbol access, and **no state is recorded per
 *    language**, so those rows state none — no word, no dot, no colour that would claim one.
 * Machine tools and the package-cache warm-up of `PD-STARTUP-006`'s as-built statement are not built in this
 * version and therefore are not drawn: a row for either would be a drawing of a mechanism that does not exist
 * (`apps/desktop/resources/setup-manifest.json` ships both lists; nothing reads them at setup time).
 *
 * **Two absences, said in their own cells.** The state cell of a unit whose state nothing records and the action
 * cell of a unit this build has no command for each carry their own words — `INIT_GRID_NO_STATE` and
 * `INIT_GRID_NO_ACTION` — rather than one mark meaning two things, and neither meaning lives in the lede or a
 * group's note alone: a cell whose sense stands only in a footnote is empty to a reader who cannot see the table.
 *
 * **Why the reading is a pure function.** `initGrid` builds the whole table from the two shapes, so a proof can
 * assert every word of every row without a window, and `InitGridSection` draws that model from one message and one
 * press — so the refusal's own surface is provable too, and the component decides nothing.
 */

/** REQ-NOTIFY-008: a held action names its condition — in the raster's own words, since it holds for two conditions
 *  and the card's sentence names only the first of them. */
export const INIT_GRID_RUNNING_REASON = 'Held while the initialization run or a code-intelligence setup is under way.';
/** REQ-NOTIFY-008: the same, before the setup's status has been read — neither word nor press may claim a state. */
export const INIT_GRID_UNREAD_REASON = "The code-intelligence setup's status has not been read yet.";
/** REQ-WORKSPACE-078: where a task row's state comes from. */
export const INIT_GRID_TASK_ORIGIN = "This workspace's initialization: section";
/** REQ-MCP-099: where a step's row comes from, once the setup status records a run. */
export const INIT_GRID_STEP_ORIGIN = "The last code-intelligence setup's own report";
/**
 * REQ-MCP-099: the same cell's named empty state — before the status records a run there is no report to name. It says
 * that the status holds nothing, not that this workspace had no setup: the status is the run host's own, one slot for
 * the process and not persisted, and it names no workspace (`mcp-setup.ts`).
 */
export const INIT_GRID_STEP_ORIGIN_NONE = 'No setup has run yet';
/** REQ-MCP-118: where a language-server row comes from. */
export const INIT_GRID_LANGUAGE_ORIGIN = 'The shipped setup manifest';
/** REQ-MCP-118: the state cell's own words for a unit no state is recorded for — never a mark meaning two things. */
export const INIT_GRID_NO_STATE = 'Not recorded';
/** PD-WORKSPACE-013: the action cell's own words for a unit this build has no command for. */
export const INIT_GRID_NO_ACTION = 'No command';
/**
 * PD-WORKSPACE-013: what "Set up again" rests on, drawn with the label it belongs to. The status that carries the restart
 * is the run host's own, one slot for the process, and it does not name the workspace it ran for (`mcp-setup.ts`) — so the
 * label's claim is stated as the status': a run in this app run. The press itself starts a setup for the workspace in
 * front of the reader, which is what the sentence says it does.
 */
export const INIT_GRID_AGAIN_BASIS = 'A setup has already run in this app run; the status does not name the workspace it ran for, so this press starts one for this workspace.';

export interface InitGridRow {
  readonly key: string;
  readonly unit: string;
  /** The unit's own note, '' where there is nothing to say. */
  readonly note: string;
  /** The state word, '' where this build records no state for the unit. */
  readonly state: string;
  /** The adopted dot for that state — null where no state is recorded and none is drawn. */
  readonly dot: StatusDotState | null;
  /** A duration or a figure beside the state, '' where none is recorded. */
  readonly measure: string;
  readonly origin: string;
  /** The row's own action, '' where this build has no command for the unit. */
  readonly actionLabel: string;
  /** Why that action is held, '' while it can be pressed or where there is none. */
  readonly actionReason: string;
  /** What the label rests on, '' where there is nothing to state beside it (PD-WORKSPACE-013). */
  readonly actionBasis: string;
}

export interface InitGridGroup {
  readonly title: string;
  /** The group's own lead sentence, drawn under its heading. */
  readonly note: string;
  readonly rows: readonly InitGridRow[];
}

export interface InitGridModel {
  readonly groups: readonly InitGridGroup[];
  readonly rows: number;
}

/** REQ-WORKSPACE-105: the ids the record names, each once, in the order the four collections are read. */
function idsOf(view: InitializationView): readonly string[] {
  const seen = new Set<string>();
  for (const id of [...view.pending, ...view.consentPending, ...view.completed, ...view.skipped]) seen.add(id);
  return [...seen];
}

/**
 * REQ-WORKSPACE-114 read at one row: what is resolved is resolved, and a task the record still owes reads as
 * running while a run is under way — REQ-WORKSPACE-109 announces each task as it starts, so a run under way is
 * a run of something this record still owes.
 */
function taskState(view: InitializationView, id: string): { readonly word: string; readonly dot: StatusDotState } {
  if (view.completed.includes(id)) return { word: 'Completed', dot: 'done' };
  if (view.skipped.includes(id)) return { word: 'Skipped', dot: 'idle' };
  return view.running ? { word: 'Running', dot: 'wait' } : { word: 'Pending', dot: 'idle' };
}

/** REQ-MCP-099: a step's own closed vocabulary, said in words a reader can act on. */
const STEP_STATE: Readonly<Record<McpSetupStep['status'], { readonly word: string; readonly dot: StatusDotState }>> = {
  pending: { word: 'Not run yet', dot: 'idle' },
  running: { word: 'Running', dot: 'wait' },
  succeeded: { word: 'Done', dot: 'done' },
  failed: { word: 'Failed', dot: 'fail' },
  'skipped-no-code': { word: 'Skipped', dot: 'idle' },
  'not-attempted': { word: 'Not attempted', dot: 'idle' },
};

/** What a step's row says in its own words; the step's output and detail stay on Settings › MCP servers (REQ-MCP-099). */
function stepNote(step: McpSetupStep): string {
  if (step.skipped === 'marker-present') return 'The project file is already there, so nothing was overwritten (REQ-MCP-099).';
  if (step.skipped === 'no-code') return 'This workspace holds no code, so the step was skipped (REQ-WORKSPACE-091).';
  if (step.id === 'create') return 'Creating the project never overwrites one already in place (REQ-MCP-099), so this row carries no action.';
  if (step.stopped === 'cancelled') return 'Stopped by the cancellation; nothing was recorded for it.';
  if (step.stopped === 'budget') return 'Stopped when its own time budget ran out.';
  if (step.status === 'failed') return "Its own output and the last 400 characters of it stand on Settings › MCP servers, on the code-intelligence card (REQ-MCP-099).";
  return '';
}

/** The three steps of the one setup, in the order the setup attempts them (REQ-MCP-099). */
function stepRows(setup: McpSetupStatus | null): readonly InitGridRow[] {
  if (setup === null) return [];
  // PD-WORKSPACE-013: where a row's state comes from is stated only once there is something to come from — before the
  // status records a run, the cell says so instead of naming a report that does not exist.
  const ran = setup.state !== 'idle' || setup.startedAt !== null;
  return setup.steps.map((step) => ({
    key: `step:${step.id}`,
    unit: step.label,
    note: stepNote(step),
    state: STEP_STATE[step.status].word,
    dot: STEP_STATE[step.status].dot,
    // REQ-MCP-099 / PD-WORKSPACE-013: the time of a step that ran to its end — the failed one included — from the one
    // reading both surfaces state it from (`mcp-setup.ts`); none for a step that never started, and none for one still
    // in flight, because the status records a step's time only with its outcome.
    measure: stepElapsed(step),
    origin: ran ? INIT_GRID_STEP_ORIGIN : INIT_GRID_STEP_ORIGIN_NONE,
    actionLabel: '',
    actionReason: '',
    actionBasis: '',
  }));
}

/** REQ-MCP-118: one declared package as the disclosure states it — name, version, licence identifier and source. */
function packageNote(pack: McpProvisioning['servers'][number]['packages'][number]): string {
  return `${pack.name} ${pack.version} (licence ${pack.license}; from ${pack.source})`;
}

/**
 * REQ-MCP-118: one row per declared language, stating the packages with their version, licence and source and the
 * provisioner — a declared language's whole part of that disclosure, the one undeclared language being stated with the
 * group (`languageNote`) — and NOTHING about state: the runtime keeps no record per language, so a word here would be
 * invented.
 */
function languageRows(provisioning: McpProvisioning | null): readonly InitGridRow[] {
  if (provisioning === null) return [];
  return provisioning.servers.map((server) => ({
    key: `language:${server.language}`,
    unit: server.language,
    note: `${server.packages.map(packageNote).join(', ')}; fetched by ${server.provisioner}.`,
    state: '',
    dot: null,
    measure: '',
    origin: INIT_GRID_LANGUAGE_ORIGIN,
    actionLabel: '',
    actionReason: '',
    actionBasis: '',
  }));
}

/**
 * REQ-MCP-118: the group's sentence — the one place a server is downloaded into, and the one further language the
 * disclosure names beside the declared ones. That disclosure is not the declared list alone, and Settings › MCP servers states
 * the same sentence; a raster that left it out would be a half-copy of the disclosure it claims to state whole.
 */
function languageNote(provisioning: McpProvisioning | null): string {
  const store = provisioning === null ? 'its own store' : provisioning.store;
  return `The bundled runtime is installed with Rotaris, its language servers are not: at a language's first symbol access it downloads that language's server into ${store}, and nothing before then. A further language the runtime supports obtains its server the same way at first use and is not declared here. No state is recorded per language, so this raster states none; the same disclosure, with each package's licence and source, stands on Settings › MCP servers.`;
}

/**
 * Everything the raster shows, from REQ-WORKSPACE-105's nine values and the setup status, and from nothing else.
 * A row with an empty `state` and a `dot` of null is a row on which no state is recorded — the language rows.
 */
export function initGrid(state: InitializationStateView, setup: McpSetupStatus | null): InitGridModel {
  const view = state.view;
  // REQ-WORKSPACE-113/114, REQ-MCP-099: a run under way holds the one row action, and a setup whose status has not
  // been read holds it too — before the status is read neither the word nor the press may claim what happened here.
  const held = view.running || setup?.state === 'running';
  const unread = setup === null;
  const tasks: readonly InitGridRow[] = idsOf(view).map((id) => {
    const s = taskState(view, id);
    const canStart = id === CODE_INTELLIGENCE_SETUP_TASK_ID;
    return {
      key: `task:${id}`,
      unit: state.labels[id] ?? id,
      note: state.descriptions[id] ?? '',
      state: s.word,
      dot: s.dot,
      measure: '',
      origin: INIT_GRID_TASK_ORIGIN,
      actionLabel: canStart ? setUpActionLabel(setup) : '',
      actionReason: canStart && unread ? INIT_GRID_UNREAD_REASON : canStart && held ? INIT_GRID_RUNNING_REASON : '',
      actionBasis: canStart && setupHasRun(setup) && !unread && !held ? INIT_GRID_AGAIN_BASIS : '',
    };
  });
  const groups: InitGridGroup[] = [
    {
      title: 'Project initialization',
      note: 'One row per id this workspace\'s record names. A resolved task says which list holds it; while a run is under way, a task the record still owes reads as running (REQ-WORKSPACE-105, REQ-WORKSPACE-114).',
      rows: tasks,
    },
    {
      title: 'Code intelligence setup',
      note: 'The three steps the one setup runs, in the order it attempts them, each with its own budget. The setup status reports them; the detail of each step stands on Settings › MCP servers (REQ-MCP-099).',
      rows: stepRows(setup),
    },
    {
      title: 'Language servers',
      note: languageNote(setup === null ? null : setup.provisioning),
      rows: languageRows(setup === null ? null : setup.provisioning),
    },
  ];
  const drawn = groups.filter((g) => g.rows.length > 0);
  return { groups: drawn, rows: drawn.reduce((n, g) => n + g.rows.length, 0) };
}

export interface InitGridProps {
  readonly state: InitializationStateView;
  readonly setup: McpSetupStatus | null;
  /**
   * PD-WORKSPACE-013: the row action's command — `mcp.setup` with `action: 'start'`, the same press Settings ›
   * Tools offers once a setup has finished. It never opens the setup dialog of REQ-WORKSPACE-113.
   */
  readonly onSetUpAgain: () => Promise<{ readonly ok: true } | { readonly ok: false; readonly message: string }>;
}

/**
 * PD-WORKSPACE-013 / REQ-NOTIFY-008: the press behind the raster's one row action. It hands the press it was given on
 * — once, and nothing else — and turns the answer into the sentence drawn where the button stood: null when the press
 * landed, the refusal's own words when it did not.
 */
export async function pressInitGridAction(onSetUpAgain: InitGridProps['onSetUpAgain']): Promise<string | null> {
  const r = await onSetUpAgain();
  return r.ok ? null : r.message;
}

export interface InitGridSectionProps {
  readonly model: InitGridModel;
  /** REQ-NOTIFY-008: the refusal the last press met, drawn where the button stood; null while there is none. */
  readonly message: string | null;
  readonly onPress: () => void;
}

/**
 * The raster as it is drawn: `initGrid`'s model, one message and the press — no state of its own, so a proof can
 * state every cell and the refusal's own surface without a window.
 */
export function InitGridSection({ model, message, onPress }: InitGridSectionProps) {
  if (model.rows === 0) return null;
  return (
    <section className="init-grid" aria-label="This workspace's initialization and the code-intelligence setup the run host reports" data-init-grid data-init-grid-rows={model.rows}>
      <p className="text-secondary init-grid__lede">
        One row per unit of this workspace's setup: the tasks its record names, and the code-intelligence setup as the run
        host reports it — one status for the process, naming no workspace it ran for. The state column repeats what the
        record or that status says and never more; the action column carries a step only where this build has a command
        for the unit.
      </p>
      <DesignTable className="init-grid__table">
        <thead>
          <tr>
            <th scope="col">Unit</th>
            <th scope="col">State</th>
            <th scope="col">Where from</th>
            <th scope="col" className="init-grid__action-cell">Action</th>
          </tr>
        </thead>
        <tbody>
          {model.groups.map((group) => (
            <Fragment key={group.title}>
              <tr className="init-grid__group-row">
                <th scope="colgroup" colSpan={4} className="init-grid__group">
                  <span className="init-grid__group-title">{group.title}</span>
                  <span className="init-grid__note">{group.note}</span>
                </th>
              </tr>
              {group.rows.map((row) => (
                <tr key={row.key} className="init-grid__row" data-init-grid-row={row.key} data-init-grid-state={row.state === '' ? 'none' : row.state}>
                  <td className="init-grid__unit-cell">
                    <span className="init-grid__unit">{row.unit}</span>
                    {row.note === '' ? null : <span className="init-grid__note">{row.note}</span>}
                  </td>
                  <td className="init-grid__state-cell">
                    {row.dot === null ? (
                      // REQ-MCP-118 / PD-WORKSPACE-013: no state is recorded for this unit, so none is drawn — no
                      // word, no dot, and no colour that would read as one. The cell says so in its own words: a cell
                      // whose sense stands only in a group's note is empty to a reader who cannot see the table.
                      <span className="init-grid__none" data-init-grid-none="state">{INIT_GRID_NO_STATE}</span>
                    ) : (
                      <span className="init-grid__state">
                        <StatusDot state={row.dot} />
                        <span data-init-grid-word>{row.state}</span>
                        {row.measure === '' ? null : <span className="init-grid__measure">{row.measure}</span>}
                      </span>
                    )}
                  </td>
                  <td className="init-grid__origin">{row.origin}</td>
                  <td className="init-grid__action-cell">
                    {row.actionLabel === '' ? (
                      // PD-WORKSPACE-013: this build has no command for the unit, and the cell says that in its own
                      // words rather than with a mark that would mean something else in the column beside it.
                      <span className="init-grid__none" data-init-grid-none="action">{INIT_GRID_NO_ACTION}</span>
                    ) : (
                      <DesignButton
                        type="button"
                        className="btn btn-secondary btn-compact"
                        disabled={row.actionReason !== ''}
                        title={row.actionReason !== '' ? row.actionReason : row.actionBasis === '' ? undefined : row.actionBasis}
                        onClick={onPress}
                        data-action="init-grid-set-up-again"
                      >
                        {row.actionLabel}
                      </DesignButton>
                    )}
                  </td>
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </DesignTable>
      {message !== null ? <p className="composer__error" role="alert" data-init-grid-refused>{message}</p> : null}
    </section>
  );
}

/**
 * The raster, mounted: it presses what it was handed and shows what came back where the button stood — as the card's
 * own refusals do (REQ-NOTIFY-008's vocabulary for a condition, and the run host's own words for a refusal).
 */
export function InitGrid({ state, setup, onSetUpAgain }: InitGridProps) {
  const [message, setMessage] = useState<string | null>(null);
  const press = async () => {
    setMessage(null);
    setMessage(await pressInitGridAction(onSetUpAgain));
  };
  return <InitGridSection model={initGrid(state, setup)} message={message} onPress={() => { void press(); }} />;
}
