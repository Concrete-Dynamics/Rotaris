import { Fragment, useState, type ReactNode } from 'react';
import { Hint } from './page.js';
import { DISPLAY_LINE_CAP_CHOICES, type DisplayView } from '@rotaris/contracts';
import { Toggle, type ConfigSettingsProps } from './ConfigSettings.js';
import { Select as DesignSelect } from '../design-system/index.js';

/**
 * The Display category's seven controls (REQ-CONFIG-403, REQ-CONFIG-472, REQ-CHAT-167), as the two row sets the fourth
 * drawn direction of the Appearance mockup groups them under (PD-SHELL-021, R-150): `TranscriptRows` is the three
 * desktop preferences, `ToolRows` the four workspace-configuration fields. Until PD-SHELL-021 these stood under a
 * "Display" heading of their own on the Appearance page; the page now draws four bands of reach (every window, this
 * window, transcript rows, tool call rows) and these rows are the last two of them. No control, no id and no
 * behaviour moved with them — `TranscriptRows` and `ToolRows` are the same elements they were, without the headings
 * the bands now supply.
 *
 * - **Three desktop preferences**, written the moment the control moves and not undone by Discard: REQ-CONFIG-403's
 *   two, in its order — auto-collapse older tool outputs, and group consecutive tool calls — and then REQ-CHAT-167's
 *   show reasoning bodies (`display/showReasoning`, default off; N71, 2026-10-13). All three are read at startup by
 *   the renderer root, which re-renders the transcript when any changes. REQ-CHAT-167 requires the reasoning switch to
 *   be reachable from the settings surface; REQ-CONFIG-403 says the category "holds two transcript toggles". The switch
 *   is placed after those two, as PD-CONFIG-004 directs (the ruling of OQ-264, 2026-10-13, under R-072).
 * - **Four workspace-configuration fields** (REQ-CONFIG-472, REQ-CHAT-166): whether tool results and inputs
 *   are shown and a rendered-line cap for each. These are destination 1, committed by Save (REQ-CONFIG-417),
 *   written to the `display:` section of the workspace `agents.yaml` (REQ-CONFIG-256) — and they nevertheless
 *   take effect on the rows already on screen the moment the control moves, being read from the pending state.
 *   Save decides what the file says; it never decides what the transcript is currently drawing.
 *
 * A cap of "Unlimited" is stored as `0` (REQ-CONFIG-172); the mapping is `displayCapToFile` in the contract,
 * so the surface and the reader cannot drift apart. Repopulating any control from the stored value emits no
 * change and does not mark the form dirty (REQ-CONFIG-419) — the equality guard is in `applyChange`.
 */
export interface DisplayRowsProps {
  /** Destination 1's four fields; absent with no configuration service, which the category states (REQ-CONFIG-424). */
  readonly config?: ConfigSettingsProps | undefined;
  /** REQ-CHAT-067 (`display/autoCollapseTools`), default off. */
  readonly autoCollapseTools: boolean;
  /** REQ-CHAT-067 (`display/groupToolCalls`), default **on**. */
  readonly groupTools: boolean;
  /** REQ-CHAT-167 (`display/showReasoning`), default off. */
  readonly showReasoning: boolean;
  readonly onAutoCollapseTools: (value: boolean) => Promise<{ ok: true } | { ok: false; reason: string }>;
  readonly onGroupTools: (value: boolean) => Promise<{ ok: true } | { ok: false; reason: string }>;
  readonly onShowReasoning: (value: boolean) => Promise<{ ok: true } | { ok: false; reason: string }>;
}

const capLabel = (cap: number | null): string => (cap === null ? 'Unlimited' : `${cap} ${cap === 1 ? 'line' : 'lines'}`);
const capKey = (cap: number | null): string => (cap === null ? 'unlimited' : String(cap));

/** REQ-CONFIG-318: a stored value outside the offered set is appended and shown, never quietly replaced. */
function capOptions(stored: number | null): readonly (number | null)[] {
  return DISPLAY_LINE_CAP_CHOICES.includes(stored) ? DISPLAY_LINE_CAP_CHOICES : [...DISPLAY_LINE_CAP_CHOICES, stored];
}

function CapSelect({ id, label, description, value, disabled, onChange }: {
  id: string; label: string; description: string; value: number | null; disabled: boolean; onChange: (cap: number | null) => void;
}) {
  return (
    <div className="settings__action">
      <label htmlFor={id}>{label}</label>
      <DesignSelect
        id={id}
        data-testid={id}
        className="input select settings__select"
        aria-label={label}
        aria-description={description}
        disabled={disabled}
        value={capKey(value)}
        onChange={(e) => onChange(e.currentTarget.value === 'unlimited' ? null : Number(e.currentTarget.value))}
      >
        {capOptions(value).map((cap) => <option key={capKey(cap)} value={capKey(cap)}>{capLabel(cap)}</option>)}
      </DesignSelect>
      <Hint>{description}</Hint>
    </div>
  );
}

/** One transcript row as data: the id it is known by, its label, its explanation and how its value is read and written. */
export interface TranscriptRow {
  readonly id: string;
  readonly label: string;
  readonly hint: string;
  readonly value: (props: DisplayRowsProps) => boolean;
  readonly write: (props: DisplayRowsProps) => (on: boolean) => Promise<{ ok: true } | { ok: false; reason: string }>;
}

/**
 * The three transcript toggles, in REQ-CONFIG-403's order with REQ-CHAT-167's after them (PD-CONFIG-004), as ONE list:
 * `TranscriptRows` draws it and the Appearance page's "Transcript rows" band states its length (`TRANSCRIPT_ROWS.length`,
 * PD-SHELL-021 clause 1). A figure written beside the rows would keep stating a number a row that moved here had left
 * behind; the list's own length cannot.
 */
export const TRANSCRIPT_ROWS: readonly TranscriptRow[] = [
  {
    id: 'auto-collapse-tools',
    label: 'Auto-collapse older tool outputs',
    hint: 'The latest tool call and its result stay open; earlier rows collapse to the tool name with a control to expand them again.',
    value: (props) => props.autoCollapseTools,
    write: (props) => props.onAutoCollapseTools,
  },
  {
    id: 'group-tools',
    label: 'Group consecutive tool calls',
    hint: 'A run of same-kind calls becomes one counting row naming the call in flight, which expands to the individual calls.',
    value: (props) => props.groupTools,
    write: (props) => props.onGroupTools,
  },
  {
    id: 'show-reasoning',
    label: 'Show reasoning bodies',
    hint: 'Reasoning rows open to show their text. Off, each shows only its summary line until you open it. A row you opened or closed yourself keeps your choice.',
    value: (props) => props.showReasoning,
    write: (props) => props.onShowReasoning,
  },
];

/** The three transcript rows, drawn from `TRANSCRIPT_ROWS` in the list's own order; a refusal is stated beneath them. */
export function TranscriptRows(props: DisplayRowsProps) {
  const [message, setMessage] = useState<string | null>(null);
  const write = async (run: () => Promise<{ ok: true } | { ok: false; reason: string }>) => {
    const r = await run();
    setMessage(r.ok ? null : r.reason);
  };
  return (
    <>
      {TRANSCRIPT_ROWS.map((row) => (
        <Toggle
          key={row.id}
          id={row.id}
          testId={row.id}
          label={row.label}
          hint={row.hint}
          on={row.value(props)}
          onChange={(v) => { void write(() => row.write(props)(v)); }}
        />
      ))}
      {message && <div className="composer__error" role="alert">{message}</div>}
    </>
  );
}

/** What one tool-call row is drawn from: the four fields' current values, whether a service was handed, and the setter. */
export interface ToolRowContext {
  readonly caps: DisplayView;
  readonly noService: boolean;
  readonly set: (key: keyof DisplayView, value: DisplayView[keyof DisplayView]) => void;
}

/** One tool-call row as data: the id it is known by, and the row it draws from that context. */
export interface ToolRow {
  readonly id: string;
  readonly draw: (context: ToolRowContext) => ReactNode;
}

/**
 * The four tool-row fields of REQ-CONFIG-166/472 as ONE list: `ToolRows` draws it and the Appearance page's
 * "Tool call rows" band states its length (`TOOL_ROWS.length`, PD-SHELL-021 clause 1), so the figure cannot be left
 * behind by a row that moved. The paragraph a window with no configuration service is told by is not one of the four
 * settings and is not counted (REQ-CONFIG-424).
 */
export const TOOL_ROWS: readonly ToolRow[] = [
  {
    id: 'show-tool-results',
    draw: ({ caps, noService, set }) => (
      <Toggle
        id="show-tool-results"
        testId="show-tool-results"
        label="Show tool results"
        hint="Draw what a tool returned on its row. Hidden, the result is still recorded and still reaches the model."
        on={caps.show_tool_results}
        disabled={noService}
        onChange={(v) => set('show_tool_results', v)}
      />
    ),
  },
  {
    id: 'tool-result-lines',
    draw: ({ caps, noService, set }) => (
      <CapSelect
        id="tool-result-lines"
        label="Result lines"
        description="How many lines of a tool result are drawn before the row states how many further lines exist."
        value={caps.tool_result_lines}
        disabled={noService || !caps.show_tool_results}
        onChange={(cap) => set('tool_result_lines', cap)}
      />
    ),
  },
  {
    id: 'show-tool-inputs',
    draw: ({ caps, noService, set }) => (
      <Toggle
        id="show-tool-inputs"
        testId="show-tool-inputs"
        label="Show tool inputs"
        hint="Draw the arguments a tool was called with on its row."
        on={caps.show_tool_inputs}
        disabled={noService}
        onChange={(v) => set('show_tool_inputs', v)}
      />
    ),
  },
  {
    id: 'tool-input-lines',
    draw: ({ caps, noService, set }) => (
      <CapSelect
        id="tool-input-lines"
        label="Input lines"
        description="How many lines of a tool input are drawn before the row states how many further lines exist. Locked while the inputs are not drawn."
        value={caps.tool_input_lines}
        disabled={noService || !caps.show_tool_inputs}
        onChange={(cap) => set('tool_input_lines', cap)}
      />
    ),
  },
];

/**
 * The four tool-row fields of REQ-CONFIG-166/472, drawn from `TOOL_ROWS`, committed by Save and read from the pending
 * state. The two caps are read through the whole value, never field by field with a nullish fallback. Measured on this
 * part's first execution: `pending?.tool_input_lines ?? 2` reads "unlimited" — which this view spells `null` — as "no
 * value" and substitutes the default, so a saved unlimited came back on the control as 2 lines while the file said 0.
 * Absent configuration and a cap of unlimited are two different things and are told apart here.
 */
export function ToolRows({ config }: { readonly config?: ConfigSettingsProps | undefined }) {
  const pending: DisplayView | null = config?.pending?.display ?? null;
  const noService = pending === null;
  const caps: DisplayView = pending ?? { show_tool_results: true, show_tool_inputs: true, tool_result_lines: 10, tool_input_lines: 2 };
  const set = (key: keyof DisplayView, value: DisplayView[keyof DisplayView]) => config?.onChange({ kind: 'display', key, value });
  return (
    <>
      {noService && <p className="text-secondary">No configuration service, so these four cannot be read or changed here.</p>}
      {TOOL_ROWS.map((row) => <Fragment key={row.id}>{row.draw({ caps, noService, set })}</Fragment>)}
    </>
  );
}
