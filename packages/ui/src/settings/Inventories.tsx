import { type ConfigSnapshot, type InstructionStateName } from '@rotaris/contracts';
import { Hint, SettingsTitle } from './page.js';
import { Table as DesignTable, ToggleSwitch } from '../design-system/index.js';

/**
 * The settings inventories (REQ-CONFIG-276, REQ-CONFIG-277, REQ-TOOLS-165). **The Tools inventory is no longer a table
 * in this file**: PD-CONFIG-019 (R-157) draws it as Settings › Tools' board's shelf — the same names, sorted, source
 * `built-in`, the runtime target as description — with each entry's state for the chosen persona beside it, so the
 * shelf remains the tab this requirement asks for and the page's own list is drawn next to it. What is left here is
 * the **Instructions** inventory, which is no longer a read-only one either (`PD-WORKSPACE-002`, narrowing
 * REQ-CONFIG-276 and REQ-CONFIG-277): it renders a dense rule table with a fourth column carrying a per-file switch.
 * It still authors nothing — the switch edits a policy over files it neither creates nor deletes, and the empty state
 * still names the file to write (REQ-CONFIG-437). Everything an entry says is carried in text, never by colour alone
 * (REQ-SHELL-149).
 *
 * Of the four inventories REQ-CONFIG-276 names, one stands here. **Hooks** has its own surface already
 * (REQ-CONFIG-354). **Plugins** is not built: REQ-TOOLS-165 requires the tab to list exactly the files the host
 * process would load and to name the personas whose `custom_tools:` list each one, so it stands on
 * REQ-TOOLS-161's loader (ADR-0025), which no code in this tree executes. Listing the folder without the loader
 * would advertise files the loader might reject, which that requirement forbids in as many words; the page says so
 * in place of the tab.
 */

/**
 * PD-WORKSPACE-002: the workspace's, the global directory's and the home- and machine-wide bases'
 * `AGENTS.md` / `CLAUDE.md` files where they exist, each described by its absolute path and carrying
 * a per-file on/off switch. Empty without a workspace. The snapshot carries the presence check plus
 * the on/off state, so this draws what it is given and probes nothing.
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

export function InstructionsSettings({ snapshot, workspace, pending, onToggle }: InstructionsSettingsProps) {
  /*
   * A row's switch shows the per-file POLICY, never the row's `enabled` — those two differ exactly when
   * the master switch is off, and a switch drawn from `enabled` would then read off for every file while
   * the policy said on, so flipping one would write a value the file already held and the screen would
   * say nothing about why. The master switch is stated in words below instead (it is file-edited: the
   * desktop save does not write `inject_agents_md`, REQ-CONFIG-256).
   */
  const policy = snapshot?.instructionsPolicy.overrides ?? {};
  const injecting = snapshot?.injectAgentsMd ?? true;
  const rows = (snapshot?.instructions ?? []).map((f) => ({
    ...f,
    switchedOn: pending?.[f.id] ?? policy[f.id] ?? 'on',
  }));
  const offCount = rows.filter((row) => row.switchedOn === 'off').length;

  if (rows.length === 0) {
    return (
      <div className="settings__section">
        <div className="settings__sect-head">
          <SettingsTitle section="Instruction files">Instructions</SettingsTitle>
        </div>
        <p className="text-secondary settings__lede">
          The instruction files reaching every agent built in this workspace. Switch a file off to keep it
          on disk while taking it out of what agents are given.
        </p>
        <p className="text-secondary" data-testid="inventory-empty">{workspace === null
          ? 'No workspace is open, so there are no instruction files to list.'
          : `No instruction files. Create AGENTS.md in ${workspace} to give every agent standing instructions, and AGENTS.override.md beside it for instructions that take precedence.`}</p>
      </div>
    );
  }
  return (
    <div className="settings__section">
      <div className="settings__sect-head">
        <SettingsTitle section="Instruction files">Instructions</SettingsTitle>
        <Hint about="Instruction files">
          Every file stays on until you switch it off; changes apply on Save.{' '}
          <code className="mono">instructions.overrides</code>{' '}
          <code className="mono">inject_agents_md</code>
        </Hint>
        <span className="settings__sect-count" data-testid="instructions-count">
          {offCount > 0
            ? <><span className="mono">{offCount}</span> of <span className="mono">{rows.length}</span> off</>
            : <><span className="mono">{rows.length}</span> active</>}
        </span>
      </div>
      <p className="text-secondary settings__lede">
        The instruction files reaching every agent built in this workspace — this project's pair, the
        global pair, and your own and machine-wide files. Switch a file off to keep it on disk while
        taking it out of what agents are given; the change applies on Save.
      </p>
      {injecting ? null : (
        <p className="text-secondary" data-testid="instructions-master-off">
          Injection is switched off for this workspace, so no instruction file is read whatever these
          switches say. Set <span className="mono">inject_agents_md: true</span> in{' '}
          <span className="mono">{workspace === null ? '.rotaris/agents.yaml' : `${workspace}/.rotaris/agents.yaml`}</span> to
          turn it back on.
        </p>
      )}
      <DesignTable className="table settings__grid settings__instructions" aria-label="Instruction files">
        <thead><tr><th>Name</th><th>Source</th><th>Path</th><th className="settings__col-toggle">Enabled</th></tr></thead>
        <tbody>
          {rows.map((f) => (
            <tr key={f.id} data-testid="inventory-row" data-name={f.name} data-source={f.source}>
              <td className="mono settings__instruction-name">{f.name}</td>
              <td className="text-secondary settings__instruction-source">{f.source}</td>
              <td className="mono text-tertiary settings__instruction-path" title={f.path}>{f.path}</td>
              <td className="settings__col-toggle">
                <ToggleSwitch
                  checked={f.switchedOn === 'on'}
                  onChange={(value) => onToggle?.(f.id, value ? 'on' : 'off')}
                  label={`Enable ${f.id}`}
                  aria-description={`Controls whether ${f.path} is injected into newly created agents`}
                  disabled={workspace === null || onToggle === undefined}
                  data-testid="instruction-toggle"
                  data-id={f.id}
                  data-on={f.switchedOn === 'on' ? 'true' : 'false'}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </DesignTable>
    </div>
  );
}

