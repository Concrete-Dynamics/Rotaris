import { useState } from 'react';
import { toolChannelsOf, type ConfigSnapshot, type RoleView } from '@rotaris/contracts';
import { Button as DesignButton, Checkbox as DesignCheckbox, Table as DesignTable } from '../design-system/index.js';
import { Hint } from './page.js';
import {
  DELEGATION_LEGEND, DELEGATION_MARKS, DELEGATION_LOCKED_TARGETS, delegationMatrixOf, delegationStatusOf, edgePressChange, edgePressPlan, edgeStateWords, rowOf, toolPressChange,
  type DelegationCell, type DelegationMatrixView, type DelegationRow,
} from './delegation-matrix.js';
import type { PendingChange, PendingSettings } from './config-state.js';

/**
 * PD-CONFIG-016 (R-151): the approved direction 1 of the Settings › Delegation mockup
 * (`docs/design/mockup/settings-delegation/01-matrix-berechtigungsraster.html`) — the delegation graph itself, one row
 * per configured, unreserved persona and one column per target, drawn above the page's existing limits, with a legend
 * that names every state a cell can draw, an inspector, a status strip, and one control that sets a leaf persona's
 * delegation tool.
 *
 * **What writes, and what only reads.** A cell is a control one presses to READ an edge: the drawn direction's cell
 * press moves the selection and nothing else, and the inspector is where an edge is edited (its "Delegation allowed"
 * switch there). This surface states two capability lists, each written WHOLE because REQ-CONFIG-101 replaces a
 * capability list wholesale: the leaf row's checkbox writes the persona's `tools` with the delegation tool among them,
 * and the inspector's edge control writes `delegates_to`. Every other field the inspector shows is a readout.
 *
 * Nothing here is a second copy of a fact the configuration holds. The groups are the delegation tool's presence in a
 * role's declared tools; the marks are the contract's `NOT_DELEGATION_TARGETS`; the counts are read off the rows; the
 * status strip's aliases are REQ-ORCH-034's `ROLE_SPAWN_ALIASES` narrowed to the targets the configuration holds, and
 * its cycle count is the loader's own delegation-cycle report (REQ-CONFIG-232).
 */
export interface DelegationMatrixProps {
  readonly snapshot: ConfigSnapshot;
  readonly pending: PendingSettings;
  readonly onChange: (change: PendingChange) => void;
  /** REQ-CONFIG-424: with no configuration service the matrix is drawn and its controls are disabled. */
  readonly disabled: boolean;
}

/** One selection: a cell, or a row (its own control). */
export interface DelegationSelection {
  readonly row: string;
  readonly target: string | null;
}

/** The model line of a persona: what it runs on where nothing states one (REQ-CONFIG-098/099). */
function modelWords(role: RoleView): string {
  return role.inherited ? `${role.effectiveModel} · inherited (${role.modelOrigin})` : role.effectiveModel;
}

export function DelegationMatrix(props: DelegationMatrixProps) {
  const { snapshot, pending, onChange, disabled } = props;
  const view = delegationMatrixOf(snapshot, pending);
  const [selected, setSelected] = useState<DelegationSelection | null>(null);

  const group = (label: string, rows: readonly DelegationRow[], first: boolean) => [
    <tr className={first ? 'del-group del-group--first' : 'del-group'} key={label}>
      <td colSpan={view.targets.length + view.locked.length + 1}>{label}</td>
    </tr>,
    ...rows.map((row) => rowElement(row)),
  ];

  const rowElement = (row: DelegationRow) => {
    const isSelectedRow = selected?.row === row.role && selected.target === null;
    const mark = row.toolChange === null ? null : DELEGATION_MARKS[row.toolChange];
    return (
      <tr className={`del-row${row.delegating ? '' : ' is-leaf'}${isSelectedRow ? ' is-selected' : ''}`} key={row.role}>
        <th scope="row" className="del-row-head">
          <DesignButton type="button" className="btn btn-ghost del-row-name" aria-pressed={isSelectedRow} onClick={() => setSelected({ row: row.role, target: null })}>
            <i className={`ph ${DELEGATION_MARKS[row.delegating ? 'allowed' : 'leaf']}`} aria-hidden="true" />
            <span className="del-row-role">{row.role}</span>
            <span className="del-row-count mono">{row.open ? 'all' : `${row.listed}/${view.targets.length}`}</span>
            {mark === null ? null : (
              <i className={`ph ${mark} del-row-mark`} aria-label="Promoted: the delegation tool is set here and not saved yet" />
            )}
          </DesignButton>
          {/* PD-CONFIG-016 clause 5: the tool is set on a LEAF row and only set — a delegation tool taken away is a file
              edit, so no act of this page states a tool list the file never held. The label is visible text, not a title. */}
          {row.delegating ? null : (
            <DesignCheckbox className="del-row-tool" checked={false} disabled={disabled} label="Delegate" onChange={() => onChange(toolPressChange(row))} />
          )}
        </th>
        {row.cells.map((cell) => cellElement(row, cell))}
        {view.locked.map((locked) => (
          <td className="del-cell-wrap is-locked" key={locked.id}>
            <DesignButton
              type="button"
              className="btn del-cell is-locked"
              aria-pressed={selected?.row === row.role && selected.target === locked.id}
              aria-label={`${row.role} → ${locked.id}: reserved (a persona the product runs itself, ${locked.reason}); not a delegation target`}
              disabled={disabled}
              onClick={() => setSelected({ row: row.role, target: locked.id })}
            >
              <i className={`ph ${DELEGATION_MARKS.locked}`} aria-hidden="true" />
            </DesignButton>
          </td>
        ))}
      </tr>
    );
  };

  const cellElement = (row: DelegationRow, cell: DelegationCell) => {
    const isSelected = selected?.row === row.role && selected.target === cell.target;
    const glyph = DELEGATION_MARKS[cell.state] ?? '';
    // A press READS the edge: it selects the cell, and the inspector is where an edge is edited. No state of a cell
    // disables it — a refused edge, a leaf's row and the diagonal are all edges worth reading.
    return (
      <td className={`del-cell-wrap${cell.narrowed ? ' is-narrowed' : ''}${isSelected ? ' is-selected' : ''}`} key={cell.target}>
        <DesignButton
          type="button"
          className={`btn del-cell is-${cell.state}`}
          aria-pressed={isSelected}
          aria-label={cell.label}
          disabled={disabled}
          onClick={() => setSelected({ row: row.role, target: cell.target })}
        >
          {glyph === '' ? null : <i className={`ph ${glyph}`} aria-hidden="true" />}
        </DesignButton>
      </td>
    );
  };

  return (
    <div className="del">
      <div className="del-workspace">
        <section className="del-pane" aria-label="Delegation matrix">
          <div className="del-head">
            <span className="del-counts mono" data-testid="del-counts">
              {view.counts.delegating} delegating · {view.counts.leaves} leaves · {view.counts.locked} reserved
            </span>
            <Hint about="Delegation matrix">
              One row per configured persona that is not reserved, one column per delegation target. A row delegates where its tools declare the
              delegation tool; a cell states whether that edge exists (<code className="mono">personas.&lt;role&gt;.delegates_to</code>), and a press on it
              selects the edge for the inspector beside the matrix. A change here is saved with the rest of this page, at the workspace scope.
            </Hint>
          </div>
          <div className="del-scroll">
            <DesignTable className="table del-matrix" aria-label="Delegation targets by persona">
              <thead>
                <tr>
                  <th scope="col" className="del-corner">Parent ↓ · Target →</th>
                  {view.targets.map((target) => (
                    <th scope="col" className="del-col" key={target.id}>
                      <span className="del-col-label">{target.id}</span>
                      <Hint about={`Target ${target.id}`}>{target.id} is a delegation target; it {target.delegating ? 'delegates itself' : 'declares no delegation tool, so it is a leaf'}.</Hint>
                    </th>
                  ))}
                  {view.locked.map((locked) => (
                    <th scope="col" className="del-col is-reserved" key={locked.id}>
                      <span className="del-col-label"><i className={`ph ${DELEGATION_MARKS.locked}`} aria-hidden="true" />{locked.id}</span>
                      <Hint about={`Reserved persona ${locked.id}`}>{locked.id} is a persona the product runs itself ({locked.reason}); no role may delegate to it (OQ-228).</Hint>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {group(`Delegating personas (${view.counts.delegating})`, view.delegating, true)}
                {group(`Leaf personas · no delegation tool (${view.counts.leaves})`, view.leaves, false)}
              </tbody>
            </DesignTable>
          </div>
          <ul className="del-legend" aria-label="Legend">
            {DELEGATION_LEGEND.map((entry) => (
              <li className="del-legend-item" key={entry.state}>
                <span className={`del-legend-mark del-legend-mark--${entry.state}`} aria-hidden="true">
                  {DELEGATION_MARKS[entry.state] === '' ? '' : <i className={`ph ${DELEGATION_MARKS[entry.state]}`} />}
                </span>
                <span className="del-legend-label">{entry.label}</span>
                <Hint about={entry.label}>{entry.description}</Hint>
              </li>
            ))}
          </ul>
        </section>
        <DelegationInspector snapshot={snapshot} view={view} selected={selected} disabled={disabled} onChange={onChange} />
      </div>
      <DelegationStatusStrip snapshot={snapshot} />
    </div>
  );
}

/** PD-CONFIG-016: the facts the page states about the configuration beneath the matrix. */
export function DelegationStatusStrip({ snapshot }: { readonly snapshot: ConfigSnapshot }) {
  const status = delegationStatusOf(snapshot);
  return (
    <footer className="del-status" aria-label="Configuration status">
      <span className="del-status-item">
        <span className={`del-status-dot${status.valid ? ' is-valid' : ''}`} aria-hidden="true" />
        {status.valid ? 'Configuration valid' : 'Configuration has errors'}
      </span>
      <span className="del-status-item">{status.cycles === 1 ? '1 delegation cycle' : `${status.cycles} delegation cycles`}</span>
      <span className="del-status-item">
        Aliases: {status.aliases.length === 0 ? 'none' : status.aliases.map((a) => `${a.alias} → ${a.target}`).join(' · ')}
      </span>
      <span className="del-status-spacer" />
      <span className="del-status-item">
        Scope: {status.scope} (<span className="mono">{status.file}</span>)
      </span>
    </footer>
  );
}

export interface DelegationInspectorProps {
  readonly snapshot: ConfigSnapshot;
  readonly view: DelegationMatrixView;
  readonly selected: DelegationSelection | null;
  readonly disabled: boolean;
  readonly onChange: (change: PendingChange) => void;
}

/**
 * PD-CONFIG-016 clause 6: what the configuration holds for the selected row or edge, and the ONE control that edits an
 * edge. Drawn as its own component so the edge's refusal and its control can be read on their own.
 */
export function DelegationInspector(props: DelegationInspectorProps) {
  const { snapshot, view, selected, disabled, onChange } = props;
  const selectedRow = selected === null ? undefined : rowOf(view, selected.row);
  const selectedView = selected === null ? undefined : snapshot.roles.find((r) => r.role === selected.row);
  const selectedTarget = selected?.target ?? null;
  const targetView = selectedTarget === null ? undefined : snapshot.roles.find((r) => r.role === selectedTarget);
  const targetLocked = selectedTarget === null ? undefined : DELEGATION_LOCKED_TARGETS.find((l) => l.id === selectedTarget);
  const targetIds = view.targets.map((t) => t.id);
  const cell = selectedRow === undefined || selectedTarget === null ? undefined : selectedRow.cells.find((c) => c.target === selectedTarget);
  // A cell of a reserved column is drawn but is no target of a row: its edge can never be written.
  const plan = selectedRow === undefined || selectedTarget === null ? null : edgePressPlan(selectedRow, targetIds, selectedTarget);

  if (selectedRow === undefined || selected === null) {
    return (
      <aside className="del-inspector" aria-label="Delegation detail">
        <p className="text-secondary del-empty">Select a row to see the persona, or a cell to see the edge between two.</p>
      </aside>
    );
  }

  return (
    <aside className="del-inspector" aria-label="Delegation detail">
      <div className="del-inspector-head">
        <h3 className="del-inspector-title mono">{selectedTarget === null ? selectedRow.role : `${selectedRow.role} → ${selectedTarget}`}</h3>
        <span className="text-secondary del-inspector-sub">{selectedTarget === null ? (selectedRow.delegating ? 'Delegating persona' : 'Leaf persona · no delegation tool') : edgeStateWords(selectedRow, selectedTarget)}</span>
        <Hint about={selectedTarget === null ? 'This persona' : 'This edge'}>
          {selectedTarget === null
            ? <>Whether this persona delegates at all is its declared tools’ doing (<code className="mono">personas.&lt;role&gt;.tools</code>): the delegation tool must be among them.</>
            : <>An edge is admitted where the role names the target (<code className="mono">personas.&lt;role&gt;.delegates_to</code>); a role that states no list may reach every target (OQ-229), and the first press on that row’s edge control writes the list in full.</>}
        </Hint>
      </div>
      {targetLocked === undefined ? null : (
        <div className="del-lock-notice" role="note"><i className={`ph ${DELEGATION_MARKS.locked}`} aria-hidden="true" /><span>{targetLocked.id} is a persona the product runs itself ({targetLocked.reason}), so no persona may delegate to it.</span></div>
      )}
      <div className="del-section">
        <h4 className="del-section-label">Connection</h4>
        {selectedTarget === null ? (
          <div className="del-prop">
            <span className="del-prop-label">May delegate</span>
            <span className="text-secondary">{selectedRow.delegating ? 'Yes' : 'No'}</span>
            <Hint about="May delegate">Set by the delegation tool in the persona’s declared tool list; the checkbox beside the row sets it.</Hint>
          </div>
        ) : (
          <>
            <div className="del-prop">
              <span className="del-prop-label">Delegation admitted</span>
              <DesignCheckbox
                className="del-edge"
                checked={cell?.permits === true}
                disabled={disabled || plan === null || !plan.ok}
                aria-label={`Delegation admitted: ${selectedRow.role} → ${selectedTarget}`}
                onChange={() => { const change = edgePressChange(selectedRow, targetIds, selectedTarget); if (change !== null) onChange(change); }}
              />
            </div>
            {/* The refusal stands in the document as text, not in a title of a disabled control: a title is neither
                focusable nor announced. The text carries a tab stop of its own (`tabIndex`), because the control it
                explains is disabled and takes no focus at all: without it no key would reach the reason. */}
            {plan === null || plan.ok ? null : <p className="text-secondary del-note del-refusal" role="note" tabIndex={0}>{plan.reason}</p>}
            <Hint about="Delegation admitted">
              The edge is the parent’s target list (<code className="mono">personas.&lt;role&gt;.delegates_to</code>), written WHOLE because REQ-CONFIG-101 replaces a
              capability list: an admitted target leaves it, a refused one joins it, and on a row that states no list the first press states the whole
              effective set, because an empty list narrows nothing (OQ-229).
            </Hint>
            <div className="del-prop">
              <span className="del-prop-label">Tool filter</span>
              <span className="text-secondary">{cell?.narrowed === true ? 'Active' : 'None'}</span>
              <Hint about="Tool filter">Where the persona states one (<code className="mono">personas.&lt;role&gt;.tool_restrictions</code>), the child receives only the tools that list grants (REQ-CONFIG-103).</Hint>
            </div>
          </>
        )}
      </div>
      {targetView === undefined ? null : (
        <div className="del-section">
          <h4 className="del-section-label">Target · {targetView.role}</h4>
          <div className="del-prop">
            <span className="del-prop-label">Alias</span>
            <span className="mono del-prop-value">{view.targets.find((t) => t.id === targetView.role)?.alias ?? 'none'}</span>
            <Hint about="Spawn alias">REQ-ORCH-034: a delegation may name the alias where one resolves to this target; with none, the role name is the only way to name it.</Hint>
          </div>
          <div className="del-prop">
            <span className="del-prop-label">Model</span>
            <span className="mono del-prop-value">{modelWords(targetView)}</span>
            <Hint about="Model">The target’s resolved model: what a role’s own `model` states, else the model its slot holds (REQ-CONFIG-098/099). A readout — the Personas category states it.</Hint>
          </div>
          {([['Read', toolChannelsOf(targetView.declaredTools).read], ['Write', toolChannelsOf(targetView.declaredTools).write], ['Terminal', toolChannelsOf(targetView.declaredTools).terminal], ['Artifacts', toolChannelsOf(targetView.declaredTools).artifacts]] as const).map(([label, count]) => (
            <div className="del-prop" key={label}>
              <span className="del-prop-label">{label}</span>
              <span className="mono del-prop-value">{count}</span>
            </div>
          ))}
          <p className="text-tertiary del-note">Read off the target’s declared tools. The delegation tool is the edge itself; nothing here edits the target.</p>
        </div>
      )}
      <div className="del-section">
        <h4 className="del-section-label">Parent · {selectedRow.role}</h4>
        <div className="del-prop">
          <span className="del-prop-label">Alias</span>
          <span className="mono del-prop-value">{selectedRow.alias ?? 'none'}</span>
        </div>
        <div className="del-prop">
          <span className="del-prop-label">Model</span>
          <span className="mono del-prop-value">{selectedView === undefined ? 'none' : modelWords(selectedView)}</span>
        </div>
        <div className="del-prop">
          <span className="del-prop-label">Permission</span>
          <span className="text-secondary">{selectedView?.permissionMode ?? 'Inherits the run’s mode'}</span>
          <Hint about="Permission">The mode the persona pins, or that it inherits the run’s (<code className="mono">personas.&lt;role&gt;.permission_mode</code>, REQ-CONFIG-109).</Hint>
        </div>
        <div className="del-prop">
          <span className="del-prop-label">Coordination only</span>
          <span className="text-secondary">{selectedView?.coordinatorOnly === true ? 'Yes' : 'No'}</span>
        </div>
        <div className="del-prop">
          <span className="del-prop-label">Read only</span>
          <span className="text-secondary">{selectedView?.readOnly === true ? 'Yes' : 'No'}</span>
        </div>
        <div className="del-prop">
          <span className="del-prop-label">Declared tools</span>
          <span className="mono del-prop-value">{selectedRow.declaredTools.length}</span>
        </div>
      </div>
    </aside>
  );
}
