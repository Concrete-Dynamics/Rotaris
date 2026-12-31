import { t } from '@rotaris/i18n';
import { Msg } from '../i18n.js';
import { useState } from 'react';
import { Hint } from './page.js';
import {
  SKILL_INVOCATION_MODE_LABELS, SKILL_INVOCATION_MODE_NAMES, SKILL_LOAD_MODE_LABELS,
  type ConfigSnapshot, type SkillInvocationModeName, type SkillLoadModeName, type SkillRow, type SkillsState,
} from '@rotaris/contracts';
import { Button, Select, Table, ToggleSwitch } from '../design-system/index.js';
import { Fatal } from './ConfigSettings.js';
import { collapseHome, elideMiddle } from '../workspace-label.js';

/**
 * The Settings **Skills** section (REQ-WORKSPACE-067, REQ-WORKSPACE-068, REQ-WORKSPACE-069,
 * REQ-WORKSPACE-151; REQ-CONFIG-343; ADR-0063; PD-CONFIG-011; PD-CONFIG-012). Structure from `docs/spec/`; the
 * craft — a ruled `TableCard` whose head carries the title, discovered/skipped count, switch and two actions,
 * and dense rule-table rows with compact per-row selects — follows the adopted List/Rules design language.
 *
 * **Two things the earlier mockup drew that the specification rejects, and they are not drawn here.** A Scope
 * column offering `persona · coder` / `session-wide`: REQ-WORKSPACE-065 makes policy per workspace and **never
 * per persona**, and its resolution record rules that out with reasons. An In-context dot and composer chip:
 * REQ-WORKSPACE-067 says the tab "SHALL show no per-agent in-context indicator and SHALL offer no composer chip".
 * What the user needs to know — which skills reach an agent and how — is the Load column together with the
 * `manual` scope label.
 *
 * **Five columns carrying all seven fields (REQ-CONFIG-343, ESC-38, REQ-WORKSPACE-067; narrowed in column count
 * by PD-CONFIG-011 clause 4).** REQ-CONFIG-343 once said five; ESC-38 ruled on 2026-09-27 for seven — Skill,
 * Source, Path, Trigger, Invocation, Load, Description (REQ-WORKSPACE-067's columns with its per-row invocation
 * selector drawn as a column) — and REQ-CONFIG-343 now counts those seven, together with the description tooltip
 * and the empty state (`SKILLS_EMPTY`). PD-CONFIG-011 clause 4 folds Path and Description into the Skill cell so
 * the rendered table has five columns in order — Skill (name, single-line description with tooltip, and elided
 * `SKILL.md` path beneath), Source, Trigger, Invocation, Load — preserving every one of the seven fields, the
 * description tooltip, and the empty state that REQ-CONFIG-343 requires. Since `PD-CONFIG-017` revision 2 the part is a
 * section of Settings › Instructions, headed by its own `h2` (the strip's jump target) with no lede and no card, and the
 * Trigger column stands only while a skill declares a trigger.
 */
export interface SkillsSettingsProps {
  readonly state: SkillsState | null;
  readonly workspace: string | null;
  /**
   * REQ-CONFIG-279/472 — the PENDING policy, as the screen holds it. The selectors are bound to this and not
   * to `state`, which is the run host's projection of what the FILES say: a choice the user has not saved yet
   * has changed no file, so a control reading the projection snaps back the moment it is redrawn.
   *
   * Found by building (ADR-0063's first execution, finding 2): the proof chose three policies, the log recorded
   * all three as chosen, and every row still read its file value. It is the same rule the Display category
   * already follows — what is drawn follows the screen, and Save decides what the file says.
   */
  readonly pending?: {
    readonly enabled: boolean;
    readonly overrides: Readonly<Record<string, SkillLoadModeName>>;
    readonly invocationOverrides: Readonly<Record<string, SkillInvocationModeName>>;
  } | undefined;
  /** The user's home, for REQ-WORKSPACE-149's collapsing of a path shown in the interface. */
  readonly home?: string | undefined;
  /** REQ-WORKSPACE-068: a policy change joins the pending settings; Save writes it (REQ-CONFIG-256/258). */
  readonly onLoadMode: (name: string, mode: SkillLoadModeName) => void;
  readonly onInvocationMode: (name: string, mode: SkillInvocationModeName) => void;
  readonly onEnabled: (enabled: boolean) => void;
  /** REQ-WORKSPACE-069: re-read from disk. Changes no policy and marks nothing dirty. */
  readonly onRescan: () => Promise<{ ok: true; count: number; skipped: number } | { ok: false; reason: string }>;
  /** REQ-WORKSPACE-151: the platform chooser, then REQ-WORKSPACE-057's rules. A dismissal changes nothing. */
  readonly onLoadFile: () => Promise<{ ok: true; cancelled: boolean; name?: string } | { ok: false; reason: string }>;
  /**
   * OQ-279 / REQ-CONFIG-478: the configuration snapshot when it did not load. The policy this category edits is
   * configuration, and an unloaded one is not the shipped defaults, so the category draws the report as Models, Personas
   * and Runtime do, and no row, switch or action (the run host refuses every `skills.*` request meanwhile).
   */
  readonly fatal?: ConfigSnapshot | undefined;
  /**
   * OQ-386 point 1: what stands in the list's place while there is no answer about the catalogue: that it is still being
   * discovered, or the refusal the read met. Null is an answer, and only then does an empty list say no skill was discovered.
   */
  readonly listNote?: string | null | undefined;
}

export const SKILLS_EMPTY = () => t('settings.skillsSettings.noPortableSkillsWereDiscovered');
export const ENABLE_SKILLS_LABEL = () => t('settings.skillsSettings.enableSkills');
export const ENABLE_SKILLS_NAME = () => t('settings.skillsSettings.enablePortableSkills');
export const ENABLE_SKILLS_DESCRIPTION = () => t('settings.skillsSettings.controlsWhetherAnyPortableSkillIs');
export const RESCAN_LABEL = () => t('settings.skillsSettings.rescanSkills');
export const RESCAN_DESCRIPTION = () => t('settings.skillsSettings.reReadsSkillFilesFromDisk');
export const LOAD_FILE_LABEL = () => t('settings.skillsSettings.loadSkillFile');
export const LOAD_FILE_DESCRIPTION = () => t('settings.skillsSettings.loadsASkillFileForThis');
/** REQ-WORKSPACE-067: the Source cell's tooltip for a skill that shadowed duplicates, its noun agreeing with how many (REQ-SHELL-044). */
export function shadowTooltip(shadowed: readonly string[]): string {
  return t('settings.skillsSettings.workspaceSkillWinsIgnoredNPlural', { n: shadowed.length, shadowed: shadowed.join('\n') });
}

/** REQ-WORKSPACE-149: home collapsed, middle-elided to a single `…`, with the full path in tooltip and description. */
function pathLabel(path: string, home: string | undefined): string {
  const collapsed = collapseHome(path, home);
  // The budget is a character count rather than a rendered width: a table cell has no measurable width until
  // it is laid out, and REQ-WORKSPACE-149's elision is against "the rendered width available to the label",
  // which the CSS enforces. This keeps a very long path from setting the column's width on its own.
  return collapsed.length <= 64 ? collapsed : elideMiddle(collapsed, 64, (s) => s.length) ?? collapsed;
}

function SkillRowView({ row, home, load, invocation, triggerColumn, onLoadMode, onInvocationMode }: { row: SkillRow; home: string | undefined; load: SkillLoadModeName; invocation: SkillInvocationModeName; triggerColumn: boolean } & Pick<SkillsSettingsProps, 'onLoadMode' | 'onInvocationMode'>) {
  const full = row.path;
  const shown = pathLabel(full, home);
  const shadowTitle = row.shadowed.length === 0 ? undefined : shadowTooltip(row.shadowed);
  const triggers = row.triggers.join(', ');
  return (
    <tr data-testid="skill-row" data-name={row.name} data-scope={row.scope} data-load={load} data-invocation={invocation} data-saved-load={row.loadMode} data-forced={row.forcedThisSession ? 'yes' : 'no'}>
      {/*
        * Dense rule-table entry (R-105 / List-Rules direction): mono identity and single-line description on one
        * baseline row, with REQ-WORKSPACE-067's elided SKILL.md path quietly beneath. Hover or focus reveals the full
        * description while keeping the cell's tooltip and accessible description intact.
        */}
      <td className="settings__skill-entry">
        <span className="settings__skill-lead">
          <span className="mono settings__skill-name">{row.name}</span>
          <span className="settings__skill-description" title={row.description} aria-description={row.description}>{row.description}</span>
        </span>
        <span className="mono text-tertiary settings__skill-path" tabIndex={0} title={full} aria-description={full}><bdi>{shown}</bdi></span>
      </td>
      <td className="text-secondary" title={shadowTitle} aria-description={shadowTitle}>
        {row.scope}
        {/* REQ-SHELL-149: the marker is never the only channel — the tooltip and the accessible description
          * carry the same sentence, and the glyph is text rather than colour. */}
        {row.shadowed.length > 0 ? <span aria-hidden="true">{'  ⓘ'}</span> : null}
      </td>
      {triggerColumn ? <td className="text-secondary settings__skill-trigger">{triggers === '' ? '—' : triggers}</td> : null}
      <td>
        <Select
          className="input select settings__skill-select"
          aria-label={t('settings.skillsSettings.invocationPolicyFor', { name: row.name })}
          value={invocation}
          onChange={(event) => onInvocationMode(row.name, event.currentTarget.value as SkillInvocationModeName)}
        >
          {SKILL_INVOCATION_MODE_NAMES.map((mode) => <option key={mode} value={mode}>{SKILL_INVOCATION_MODE_LABELS[mode]}</option>)}
        </Select>
      </td>
      <td>
        {/*
          * REQ-WORKSPACE-073: this shows the PERSISTED policy and never the session force, so a typed command
          * can never make the screen claim a workspace was reconfigured. The four options are in the order
          * REQ-WORKSPACE-067 lists them, which is not the order of the underlying vocabulary.
          */}
        <Select
          className="input select settings__skill-select"
          aria-label={t('settings.skillsSettings.loadPolicyFor', { name: row.name })}
          value={load}
          onChange={(event) => onLoadMode(row.name, event.currentTarget.value as SkillLoadModeName)}
        >
          {(['name-only', 'on', 'user-invocable-only', 'off'] as const).map((mode) => <option key={mode} value={mode}>{SKILL_LOAD_MODE_LABELS[mode]}</option>)}
        </Select>
      </td>
    </tr>
  );
}

export function SkillsSettings({ state, workspace, home, pending, onLoadMode, onInvocationMode, onEnabled, onRescan, onLoadFile, fatal, listNote }: SkillsSettingsProps) {
  const [busy, setBusy] = useState<'rescan' | 'load' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  if (fatal !== undefined && !fatal.loadOk) return <Fatal snapshot={fatal} />;
  const skills = state?.skills ?? [];
  const skippedCount = state?.skipped.length ?? 0;
  const manualCount = skills.filter((row) => row.scope === 'manual').length;
  const triggerColumn = skills.some((row) => row.triggers.length > 0);
  // The pending value where the screen holds one, else what the files resolved to.
  const enabled = pending?.enabled ?? state?.enabled ?? true;
  const noWorkspace = workspace === null;

  const rescan = async () => {
    setBusy('rescan');
    const r = await onRescan();
    setBusy(null);
    setMessage(r.ok ? t('settings.skillsSettings.rescannedFoundSkipped', { count: r.count, skipped: r.skipped }) : r.reason);
  };
  const loadFile = async () => {
    setBusy('load');
    const r = await onLoadFile();
    setBusy(null);
    // REQ-WORKSPACE-151: a dismissal returns no selection and changes nothing — including this line.
    if (r.ok && r.cancelled) return;
    setMessage(r.ok ? t('settings.skillsSettings.loadedForThisSession', { name: r.name ?? t('settings.skillsSettings.theSkill') }) : t('settings.skillsSettings.notLoaded', { reason: r.reason }));
  };

  return (
    <div className="settings__section" data-stage="skills" data-testid="skills-card">
      <div className="settings__sect-head">
        <h2 className="settings__subtitle" id="instr-skills" tabIndex={-1}>{t('settings.skillsSettings.skills')}</h2>
        <Hint about={t('settings.skillsSettings.skills')}>
          {t('settings.skillsSettings.onDemandListedByNameAnd')}
        </Hint>
        <span className="instr-skills__actions">
          {!noWorkspace && state !== null ? (
            <span className="settings__sect-count" data-testid="skills-count">
              <span className="mono">{skills.length - manualCount}</span>{' '}{t('settings.skillsSettings.found')}
              {manualCount > 0 ? <>{' '}<Msg id="settings.skillsSettings.manual" values={{ span: <span className="mono">{manualCount}</span> }} /></> : null}
              {skippedCount > 0 ? <>{' '}<Msg id="settings.skillsSettings.skipped" values={{ span: <span className="mono">{skippedCount}</span> }} /></> : null}
            </span>
          ) : null}
          <span className="text-secondary instr-skills__switch-label">{ENABLE_SKILLS_LABEL()}</span>
          <ToggleSwitch
            checked={enabled}
            onChange={onEnabled}
            label={ENABLE_SKILLS_NAME()}
            aria-description={ENABLE_SKILLS_DESCRIPTION()}
            disabled={noWorkspace}
            data-testid="skills-enabled"
          />
          <Button
            type="button" className="btn btn-secondary btn-compact" data-testid="skills-rescan"
            aria-description={RESCAN_DESCRIPTION()} title={RESCAN_DESCRIPTION()}
            disabled={noWorkspace || busy !== null} onClick={() => { void rescan(); }}
          >
            <i className="ph ph-arrow-clockwise" aria-hidden="true" />{busy === 'rescan' ? t('settings.skillsSettings.rescanning') : RESCAN_LABEL()}
          </Button>
          <Button
            type="button" className="btn btn-secondary btn-compact" data-testid="skills-load-file"
            aria-description={LOAD_FILE_DESCRIPTION()} title={LOAD_FILE_DESCRIPTION()}
            disabled={noWorkspace || busy !== null} onClick={() => { void loadFile(); }}
          >
            <i className="ph ph-file-plus" aria-hidden="true" />{busy === 'load' ? t('settings.skillsSettings.loading') : LOAD_FILE_LABEL()}
          </Button>
        </span>
      </div>
      {skills.length === 0 ? (
        !noWorkspace && listNote != null
          ? <p className="text-secondary" role="status" data-testid="skills-list-note">{listNote}</p>
          : <p className="text-secondary" data-testid="skills-empty">{noWorkspace ? t('settings.skillsSettings.noWorkspaceIsOpenSoThere') : SKILLS_EMPTY()}</p>
      ) : (
        <Table className="table settings__grid settings__skills" aria-label={t('settings.skillsSettings.portableSkills')}>
          <thead><tr><th>{t('settings.skillsSettings.skill')}</th><th>{t('common.source')}</th>{triggerColumn ? <th>{t('settings.skillsSettings.trigger')}</th> : null}<th>{t('settings.skillsSettings.invocation')}</th><th>{t('settings.skillsSettings.load')}</th></tr></thead>
          <tbody>
            {skills.map((row) => (
              <SkillRowView
                key={row.name} row={row} home={home} triggerColumn={triggerColumn}
                load={pending?.overrides[row.name] ?? row.loadMode}
                invocation={pending?.invocationOverrides[row.name] ?? row.invocationMode}
                onLoadMode={onLoadMode} onInvocationMode={onInvocationMode}
              />
            ))}
          </tbody>
        </Table>
      )}
      {/*
        * REQ-WORKSPACE-053: a file that could not be read is never silently absent. The table lists what was
        * discovered; this lists what was not, with the reason, so a user who expected a skill can see why.
        */}
      {skippedCount > 0 ? (
        <>
          <h3 className="settings__heading">{t('settings.skillsSettings.filesThatWereSkipped')}</h3>
          <Table className="table settings__grid settings__skills-skipped" aria-label={t('settings.skillsSettings.skippedSkillFiles')}>
            <thead><tr><th>{t('settings.skillsSettings.path')}</th><th>{t('settings.skillsSettings.reason')}</th></tr></thead>
            <tbody>
              {state!.skipped.map((s) => (
                <tr key={s.path} data-testid="skill-skipped" data-path={s.path}>
                  <td className="mono text-secondary settings__skill-path" title={s.path} aria-description={s.path}>{pathLabel(s.path, home)}</td>
                  <td className="text-secondary">{s.reason}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </>
      ) : null}
      {message === null ? null : <p className="text-secondary instr-skills__message" role="status" data-testid="skills-message">{message}</p>}
    </div>
  );
}
