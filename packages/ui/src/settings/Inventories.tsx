import type { ReactNode } from 'react';
import { type ConfigSnapshot, type InstructionStateName } from '@rotaris/contracts';
import { Hint } from './page.js';
import { Table as DesignTable, ToggleSwitch } from '../design-system/index.js';
import { instructionFileOutcomes, type InstructionFileOutcome } from './instructions-flow.js';

/**
 * The settings inventories (REQ-CONFIG-276, REQ-CONFIG-277, REQ-TOOLS-165). **The Tools inventory is no longer a table
 * in this file**: PD-CONFIG-019 draws it as Settings › Tools' checklist. What is left here is the **Instructions**
 * inventory, which is no longer a read-only one either (`PD-WORKSPACE-002`, narrowing REQ-CONFIG-276 and REQ-CONFIG-277):
 * a dense rule table carrying a per-file switch and, since `PD-CONFIG-017` revision 2, what the settings make of each
 * file. It still authors nothing — the switch edits a policy over files it neither creates nor deletes, and the empty
 * state still names the file to write (REQ-CONFIG-437). Everything an entry says is carried in text, never by colour
 * alone (REQ-SHELL-149).
 *
 * Of the four inventories REQ-CONFIG-276 names, one stands here. **Hooks** has its own surface already
 * (REQ-CONFIG-354). **Plugins** is not built: REQ-TOOLS-165 requires the tab to list exactly the files the host
 * process would load, so it stands on REQ-TOOLS-161's loader (ADR-0025), which no code in this tree executes.
 */
export interface InstructionsSettingsProps {
  readonly snapshot: ConfigSnapshot | null;
  readonly workspace: string | null;
  /**
   * The PENDING policy, as the screen holds it — bound to this and not to the snapshot's rows, so a
   * choice the user has not saved yet does not snap back the moment the screen redraws (the same rule
   * the Skills category follows).
   */
  readonly pending?: Readonly<Record<string, InstructionStateName>> | undefined;
  /** A switch change joins the pending settings; Save writes it (PD-WORKSPACE-002). */
  readonly onToggle?: ((id: string, value: InstructionStateName) => void) | undefined;
}

/** PD-CONFIG-017 revision 2 §1: the By settings cell, in words. */
function outcomeWords(outcome: InstructionFileOutcome): string {
  const state = outcome.state;
  return state.kind === 'used' ? 'Used' : state.kind === 'off' ? 'Off' : state.kind === 'replaced' ? `Replaced by ${state.by}` : 'Not used';
}

function Head({ count }: { readonly count?: ReactNode }) {
  return (
    <div className="settings__sect-head">
      <h2 className="settings__subtitle" id="instr-files" tabIndex={-1}>Instruction files</h2>
      <Hint about="Instruction files">
        Your settings select these files; a run reads them when it starts, skips an empty or unreadable one and cuts each at 32 KB,
        all together at 128 KB, at a line end. An enabled override file replaces the file of the same name beside it.
      </Hint>
      {count === undefined ? null : <span className="settings__sect-count" data-testid="instructions-count">{count}</span>}
    </div>
  );
}

export function InstructionsSettings({ snapshot, workspace, pending, onToggle }: InstructionsSettingsProps) {
  /*
   * A row's switch shows the per-file POLICY, never the row's `enabled` — those two differ exactly when the master switch is
   * off, and a switch drawn from `enabled` would then read off for every file while the policy said on. The master switch is
   * stated in words instead (it is file-edited: the desktop save does not write `inject_agents_md`, REQ-CONFIG-256).
   */
  const policy = snapshot?.instructionsPolicy.overrides ?? {};
  const rows = (snapshot?.instructions ?? []).map((f) => ({ ...f, switchedOn: pending?.[f.id] ?? policy[f.id] ?? 'on' }));

  if (snapshot === null || rows.length === 0) {
    return (
      <div className="settings__section" data-stage="context">
        <Head />
        <p className="text-secondary" data-testid="inventory-empty">{workspace === null
          ? 'No workspace is open, so there are no instruction files to list.'
          : `No instruction files. Create AGENTS.md in ${workspace} to give every agent standing instructions, and AGENTS.override.md beside it for instructions that take precedence.`}</p>
      </div>
    );
  }
  const outcomes = instructionFileOutcomes(snapshot, pending);
  const tally = (kind: string) => Object.values(outcomes).filter((o) => o.state.kind === kind).length;
  const [used, replaced, off] = [tally('used'), tally('replaced'), tally('off')];
  const count = !snapshot.loadOk
    ? <><span className="mono">0</span> used · the configuration did not load</>
    : !snapshot.injectAgentsMd
      ? <><span className="mono">0</span> used · instruction files are off</>
      : <><span className="mono">{used}</span> used{replaced > 0 ? <> · <span className="mono">{replaced}</span> replaced</> : null}{off > 0 ? <> · <span className="mono">{off}</span> off</> : null}</>;
  return (
    <div className="settings__section" data-stage="context">
      <Head count={count} />
      {!snapshot.loadOk || snapshot.injectAgentsMd ? null : (
        <p className="text-secondary instr-files__master" data-testid="instructions-master-off">
          <i className="ph ph-warning" aria-hidden="true" />
          <span>
            <strong>Instruction files are off for this workspace</strong>, so agents get none of these, whatever the switches say. To turn
            them on, set <span className="mono">inject_agents_md: true</span> in{' '}
            <span className="mono">{workspace === null ? '.rotaris/agents.yaml' : `${workspace}/.rotaris/agents.yaml`}</span>.
          </span>
        </p>
      )}
      <DesignTable className="table settings__grid settings__instructions" aria-label="Instruction files">
        <thead><tr><th>Name</th><th>Source</th><th>Path</th><th>By settings</th><th className="settings__col-toggle">Enabled</th></tr></thead>
        <tbody>
          {rows.map((f) => {
            const outcome = outcomes[f.id]!;
            return (
              <tr key={f.id} data-testid="inventory-row" data-name={f.name} data-source={f.source} data-outcome={outcome.state.kind}>
                <td className="mono settings__instruction-name">{f.name}</td>
                <td className="text-secondary settings__instruction-source">{f.source}</td>
                {/* The path is cut at its start, so its file name stays; the focus unwraps it whole. */}
                <td className="mono text-tertiary settings__instruction-path" tabIndex={0} title={f.path}><bdi>{f.path}</bdi></td>
                <td className="instr-files__outcome" data-by-settings>
                  {outcomeWords(outcome)}{outcome.unsaved ? <span className="instr-files__unsaved"> · unsaved</span> : null}
                </td>
                <td className="settings__col-toggle">
                  <ToggleSwitch
                    checked={f.switchedOn === 'on'}
                    onChange={(value) => onToggle?.(f.id, value ? 'on' : 'off')}
                    label={`Enable ${f.id}`}
                    aria-description={`Controls whether ${f.path} is injected into newly created agents`}
                    disabled={workspace === null || onToggle === undefined || !snapshot.loadOk}
                    data-testid="instruction-toggle"
                    data-id={f.id}
                    data-on={f.switchedOn === 'on' ? 'true' : 'false'}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </DesignTable>
    </div>
  );
}
