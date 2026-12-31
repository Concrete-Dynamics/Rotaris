import { t } from '@rotaris/i18n';
import { Msg } from '../i18n.js';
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
  return state.kind === 'used' ? t('settings.inventories.used') : state.kind === 'off' ? t('settings.inventories.off') : state.kind === 'replaced' ? t('settings.inventories.replacedBy', { by: state.by }) : t('settings.inventories.notUsed');
}

function Head({ count }: { readonly count?: ReactNode }) {
  return (
    <div className="settings__sect-head">
      <h2 className="settings__subtitle" id="instr-files" tabIndex={-1}>{t('settings.inventories.instructionFiles')}</h2>
      <Hint about={t('settings.inventories.instructionFiles')}>
        {t('settings.inventories.yourSettingsSelectTheseFilesA')}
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
          ? t('settings.inventories.noWorkspaceIsOpenSoThere')
          : t('settings.inventories.noInstructionFilesCreateAGENTSMd', { workspace })}</p>
      </div>
    );
  }
  const outcomes = instructionFileOutcomes(snapshot, pending);
  const tally = (kind: string) => Object.values(outcomes).filter((o) => o.state.kind === kind).length;
  const [used, replaced, off] = [tally('used'), tally('replaced'), tally('off')];
  const count = !snapshot.loadOk
    ? <><Msg id="settings.inventories.usedTheConfigurationDidNotLoad" values={{ span: <span className="mono">0</span> }} /></>
    : !snapshot.injectAgentsMd
      ? <><Msg id="settings.inventories.usedInstructionFilesAreOff" values={{ span: <span className="mono">0</span> }} /></>
      : <><span className="mono">{used}</span>{' '}{t('settings.inventories.used2')}{replaced > 0 ? <>{' '}<Msg id="settings.inventories.replaced" values={{ span: <span className="mono">{replaced}</span> }} /></> : null}{off > 0 ? <>{' '}<Msg id="settings.inventories.off2" values={{ span: <span className="mono">{off}</span> }} /></> : null}</>;
  return (
    <div className="settings__section" data-stage="context">
      <Head count={count} />
      {!snapshot.loadOk || snapshot.injectAgentsMd ? null : (
        <p className="text-secondary instr-files__master" data-testid="instructions-master-off">
          <i className="ph ph-warning" aria-hidden="true" />
          <span>
            <Msg id="settings.inventories.soAgentsGetNoneOfThese" values={{ strong: <strong>{t('settings.inventories.instructionFilesAreOffForThis')}</strong>, span: <span className="mono">{'inject_agents_md: true'}</span>, span2: <span className="mono">{workspace === null ? '.rotaris/agents.yaml' : `${workspace}/.rotaris/agents.yaml`}</span> }} />
          </span>
        </p>
      )}
      <DesignTable className="table settings__grid settings__instructions" aria-label={t('settings.inventories.instructionFiles')}>
        <thead><tr><th>{t('settings.inventories.name')}</th><th>{t('common.source')}</th><th>{t('settings.inventories.path')}</th><th>{t('settings.inventories.bySettings')}</th><th className="settings__col-toggle">{t('settings.inventories.enabled')}</th></tr></thead>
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
                  {outcomeWords(outcome)}{outcome.unsaved ? <span className="instr-files__unsaved">{' '}{t('settings.inventories.unsaved')}</span> : null}
                </td>
                <td className="settings__col-toggle">
                  <ToggleSwitch
                    checked={f.switchedOn === 'on'}
                    onChange={(value) => onToggle?.(f.id, value ? 'on' : 'off')}
                    label={t('settings.inventories.enable', { id: f.id })}
                    aria-description={t('settings.inventories.controlsWhetherIsInjectedIntoNewly', { path: f.path })}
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
