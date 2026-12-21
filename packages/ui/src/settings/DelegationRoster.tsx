import { useState } from 'react';
import type { ConfigSnapshot } from '@rotaris/contracts';
import { Button as DesignButton, Checkbox as DesignCheckbox } from '../design-system/index.js';
import { Hint } from './page.js';
import {
  DELEGATION_LAST_TARGET_REASON, delegatePressChange, delegationCyclesOf, delegationRowsOf, delegationSummaryOf, RESERVED_PERSONAS, targetModeChange, targetPressChange,
  type DelegationRow,
} from './delegation-roster.js';
import { settleRoleLists, type PendingChange, type PendingSettings } from './config-state.js';

/**
 * PD-CONFIG-016 revision 2: who may start other agents, one row per persona. The switch is the act most people come for;
 * whom a delegating persona may start opens in the row. It replaced a persona-by-persona grid whose cells said "leaf"
 * for eleven rows in twelve and could only be edited in a pane beside it.
 */
export interface DelegationRosterProps {
  readonly snapshot: ConfigSnapshot;
  readonly pending: PendingSettings;
  readonly onChange: (change: PendingChange) => void;
  /** REQ-CONFIG-424: with no configuration service the rows are drawn and their controls are disabled. */
  readonly disabled: boolean;
}

export function DelegationRoster({ snapshot, pending, onChange, disabled }: DelegationRosterProps) {
  const [open, setOpen] = useState<string | null>(null);
  const rows = delegationRowsOf(snapshot, pending);
  const settle = (change: PendingChange) => {
    const owner = change.kind === 'role' ? snapshot.roles.find((r) => r.role === change.role) : undefined;
    onChange(change.kind === 'role' && owner !== undefined ? settleRoleLists(owner, change) : change);
  };
  const cycles = delegationCyclesOf(snapshot);
  return (
    <section className="roster" aria-labelledby="who-may-delegate" data-delegation-roster>
      <div className="roster__head">
        <h2 className="settings__heading" id="who-may-delegate">Who may delegate</h2>
        <span className="text-secondary" data-delegation-count>{rows.filter((r) => r.delegating).length} of {rows.length} personas</span>
        <Hint about="Who may delegate">
          A persona may start other agents when it has the <span className="mono">delegate</span> tool, which this switch and the Tools page both set. Changes are saved to this workspace’s configuration.
          Rotaris runs {RESERVED_PERSONAS.join(', ')} itself, so no persona can start them.
        </Hint>
      </div>
      {cycles.length === 0 ? null : (
        <p className="composer__error" role="alert" data-delegation-cycles>The saved configuration lets personas start each other in a circle, so unattended runs are refused. {cycles.join('; ')}.</p>
      )}
      <ul className="roster__rows">
        {rows.map((row) => <RosterRow key={row.role} row={row} open={open === row.role} onOpen={(next) => setOpen(next ? row.role : null)} onChange={settle} disabled={disabled} />)}
      </ul>
    </section>
  );
}

/** One persona: its switch, whom it may start, and, opened, the choice of whom. */
export function RosterRow({ row, open, onOpen, onChange, disabled }: { readonly row: DelegationRow; readonly open: boolean; readonly onOpen: (open: boolean) => void; readonly onChange: (change: PendingChange) => void; readonly disabled: boolean }) {
  const only = row.stated.length > 0;
  const send = (change: PendingChange | null) => { if (change !== null) onChange(change); };
  const labelId = `delegates-${row.role}-label`;
  const panelId = `delegates-${row.role}-targets`;
  const lastTool = row.delegating && delegatePressChange(row, false) === null;
  const admitted = row.targets.filter((t) => t.permits);
  const narrowed = row.targets.filter((t) => t.narrowed).map((t) => t.id);
  const expanded = open && row.delegating;
  return (
    <li className="roster__row" data-delegation-row={row.role} data-delegating={row.delegating ? 'yes' : 'no'} data-changed={row.changed ? '' : undefined}>
      <div className="roster__line">
        <span className="mono roster__name" id={labelId}>{row.role}</span>
        <DesignButton type="button" className={`toggle${row.delegating ? ' is-on' : ''}`} role="switch" aria-checked={row.delegating} aria-label={`${row.role} may delegate`}
          disabled={disabled || lastTool} onClick={() => send(delegatePressChange(row, !row.delegating))} />
        <span className={row.delegating ? 'roster__summary' : 'text-tertiary roster__summary'}>{delegationSummaryOf(row)}{lastTool ? ' · its only tool, so it stays on' : ''}{row.changed ? <span className="roster__unsaved"> · unsaved</span> : null}</span>
        {row.delegating ? (
          <DesignButton type="button" className="btn btn-ghost btn-compact" aria-expanded={expanded} aria-controls={panelId} aria-label={`${expanded ? 'Close' : 'Choose'} whom ${row.role} may start`} onClick={() => onOpen(!expanded)}>
            {expanded ? 'Close' : 'Choose'}
          </DesignButton>
        ) : null}
      </div>
      {expanded ? (
        <div className="roster__targets" id={panelId}>
          <div className="seg" role="radiogroup" aria-label={`Whom ${row.role} may start`}>
            <DesignButton type="button" role="radio" aria-checked={!only} className={`seg-opt${only ? '' : ' is-active'}`} disabled={disabled} onClick={() => send(targetModeChange(row, false))}>Any persona</DesignButton>
            <DesignButton type="button" role="radio" aria-checked={only} className={`seg-opt${only ? ' is-active' : ''}`} disabled={disabled} onClick={() => send(targetModeChange(row, true))}>Only these</DesignButton>
          </div>
          {only ? (
            <>
              <ul className="roster__grid">
                {row.targets.map((target) => (
                  <li key={target.id}>
                    <DesignCheckbox checked={target.permits} disabled={disabled || (target.permits && admitted.length === 1)} data-delegation-target={target.id}
                      onChange={() => send(targetPressChange(row, target.id))} label={<span className="mono">{target.id}</span>}
                      {...(target.id === row.role ? { hint: 'Itself: a cycle' } : target.narrowed ? { hint: 'With fewer tools' } : {})} />
                  </li>
                ))}
              </ul>
              {admitted.length === 1 ? <p className="text-secondary settings__hint" role="note">{DELEGATION_LAST_TARGET_REASON}</p> : null}
            </>
          ) : <p className="text-secondary settings__hint">Includes personas added later.{narrowed.length === 0 ? '' : ` With fewer tools: ${narrowed.join(', ')}.`}</p>}
        </div>
      ) : null}
    </li>
  );
}
