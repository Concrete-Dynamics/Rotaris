import { useState } from 'react';
import { isBuiltInRole, type ConfigSnapshot, type InstructionStateName, type PlaybookCatalogue } from '@rotaris/contracts';
import { Button as DesignButton, Input as DesignInput, SegmentedControl, Select as DesignSelect, TextArea as DesignTextArea } from '../design-system/index.js';
import { Fatal } from './ConfigSettings.js';
import { Hint } from './page.js';
import { InstructionsSettings } from './Inventories.js';
import { SkillsSettings, type SkillsSettingsProps } from './SkillsSettings.js';
import { roleDisplayName } from './persona-names.js';
import type { PendingChange, PendingSettings } from './config-state.js';
import {
  INSTRUCTIONS_EDIT_SCOPE, INTENT_CLASSIFIER, PROMPT_SOURCES,
  instructionFilesWord, playbookWord, promptReplacesWord, promptSourceOf, promptSourceWord, promptValuesOf, skillsWord, thenLine,
  sourcePressPlan, inlineTextChange, promptFilePathChange, takenBack, variantsChange, FILE_NEEDS_PATH_REASON, type PromptSource,
} from './instructions-flow.js';

/**
 * PD-CONFIG-017 revision 2 (R-154), with PD-CONFIG-011 revision 2 §3: Settings › Instructions answers first. A strip names,
 * for the persona it selects, the parts the engine assembles in their order, each with what the settings select for it and
 * a jump to its section; the sections follow as Instruction files, Skills, Role prompt and Playbook.
 *
 * **What writes, and where.** Three fields of the selected role — `personas.<role>.system_prompt`,
 * `personas.<role>.system_prompt_file` and `personas.<role>.model_family_variants` (REQ-CONFIG-100) — travel as
 * destination 1's role edits: saved by Save, reverted by Discard, written at the scope the facts line shows
 * (REQ-CONFIG-259/463). The files keep the per-file switches `PD-WORKSPACE-002` gave them and the skills the policy
 * `ADR-0063` gave them.
 *
 * **The empty inline prompt is refused, never silently stored.** The run host reads a falsy `system_prompt` as
 * unstated and falls through to `system_prompt_file`, so a stored empty string would leave this screen drawing
 * "Inline" while the agent received the file.
 */
export interface InstructionsFlowProps {
  readonly snapshot: ConfigSnapshot | null;
  readonly workspace: string | null;
  /** PD-WORKSPACE-002: the PENDING per-file policy, bound to the screen and not to the snapshot's resolved rows. */
  readonly pending?: Readonly<Record<string, InstructionStateName>> | undefined;
  readonly onToggle?: ((id: string, value: InstructionStateName) => void) | undefined;
  /** The whole pending settings, for the role prompt edits (destination 1). */
  readonly settings?: PendingSettings | null | undefined;
  readonly onChange?: ((change: PendingChange) => void) | undefined;
  /** ADR-0063: the Skills part's data and actions; the strip counts from its pending policy. */
  readonly skills?: Omit<SkillsSettingsProps, 'workspace' | 'fatal'> | undefined;
  /** REQ-ORCH-026: the built-in playbook catalogue; null while unanswered or refused. */
  readonly playbooks?: PlaybookCatalogue | null | undefined;
  /** The reason the catalogue read was refused, or null. */
  readonly playbooksError?: string | null | undefined;
  /** REQ-CONFIG-424: with no configuration service the editor is drawn and its controls are disabled. */
  readonly disabled?: boolean;
  /** The configuration read in flight, and its refusal: while there is no snapshot the page says which, and nothing else. */
  readonly loading?: boolean;
  readonly error?: string | null;
}

/** A jump focuses its section's heading, which scrolls it into view. */
function jumpTo(document: Document | undefined, id: string): void {
  const heading = document?.getElementById(id);
  heading?.scrollIntoView({ block: 'start' });
  heading?.focus({ preventScroll: true });
}

/**
 * PD-CONFIG-017 clause 6: the variants editor. The map is drawn as the file holds it — the family key as text, its
 * variant editable, one Remove per row — and a draft row adds one. Every edit writes the whole map (`variantsChange`).
 */
function VariantList({ values, disabled, onWrite }: {
  readonly values: Readonly<Record<string, string>> | null;
  readonly disabled: boolean;
  readonly onWrite: (rows: readonly { readonly family: string; readonly variant: string }[]) => void;
}) {
  const [draftFamily, setDraftFamily] = useState('');
  const rows = Object.entries(values ?? {}).map(([family, variant]) => ({ family, variant }));
  return (
    <div className="instr-role__variants">
      {rows.map((row) => (
        <div className="instr-role__variant" key={row.family}>
          <span className="mono instr-role__family">{row.family}</span>
          <DesignInput
            className="input mono"
            aria-label={`Variant text for ${row.family}`}
            value={row.variant}
            disabled={disabled}
            onChange={(event) => onWrite(rows.map((r) => (r.family === row.family ? { family: r.family, variant: event.target.value } : r)))}
          />
          <DesignButton
            type="button" className="btn btn-ghost btn-compact" disabled={disabled}
            onClick={() => {
              onWrite(rows.filter((r) => r.family !== row.family));
              // The pressed row leaves the page; the focus goes to the field that adds one, never to the document.
              if (typeof document !== 'undefined') document.getElementById('instr-flow-new-family')?.focus();
            }}
          >
            Remove {row.family}
          </DesignButton>
        </div>
      ))}
      <div className="instr-role__variant instr-role__variant--new">
        <DesignInput
          id="instr-flow-new-family"
          className="input mono"
          aria-label="New variant family"
          placeholder="claude, gpt or gemini"
          value={draftFamily}
          disabled={disabled}
          onChange={(event) => setDraftFamily(event.target.value)}
        />
        <DesignButton
          type="button"
          className="btn btn-secondary btn-compact"
          disabled={disabled || draftFamily.trim() === ''}
          onClick={() => { onWrite([...rows, { family: draftFamily.trim(), variant: '' }]); setDraftFamily(''); }}
        >
          Add variant
        </DesignButton>
      </div>
      <p className="instr-role__note" data-testid="instr-flow-variants-note">Saved in the file; agents do not use them yet.</p>
    </div>
  );
}

export function InstructionsFlow(props: InstructionsFlowProps) {
  const { snapshot, workspace, pending, onToggle, settings = null, onChange, skills, playbooks = null, playbooksError = null, disabled = false, loading = false, error = null } = props;
  const roles = snapshot?.roles ?? [];
  /** The persona the person chose, null until they choose one: until then the default persona, once the configuration arrives. */
  const [selected, setSelected] = useState<string | null>(null);
  const [scope, setScope] = useState<'workspace' | 'global'>(INSTRUCTIONS_EDIT_SCOPE);
  const [refusal, setRefusal] = useState<string | null>(null);
  if (workspace === null) return <p className="text-secondary">Open a workspace first.</p>;
  if (snapshot === null) return <p className="text-secondary">{loading ? 'Reading the configuration…' : error ?? 'No configuration service.'}</p>;
  const loaded = snapshot.loadOk;
  const role = roles.find((r) => r.role === (selected ?? snapshot.defaultPersona)) ?? roles[0];
  const classifier = role?.role === INTENT_CLASSIFIER;
  const builtIn = role !== undefined && isBuiltInRole(role.role);
  const values = promptValuesOf(role, settings, scope);
  const source = promptSourceOf(values);
  const sourceWord = role === undefined ? '' : promptSourceWord(role, settings);
  const write = (change: Extract<PendingChange, { kind: 'role' }> | null) => { if (change !== null && role !== undefined) onChange?.(takenBack(change, role)); };
  const refusedField = refusal === null ? null : refusal === FILE_NEEDS_PATH_REASON ? 'instr-flow-file' : 'instr-flow-prompt';
  const pressSource = (next: string) => {
    // The active source pressed again refuses nothing, and what it writes is the value already held: taken back to the saved
    // value, or equal to the pending edit, so the form does not change.
    if (role === undefined) return;
    const plan = sourcePressPlan(role.role, scope, values, next as PromptSource);
    setRefusal(plan.reason);
    write(plan.change);
    // A refusal names the field it needs, and the focus goes there.
    if (plan.reason !== null && typeof document !== 'undefined') document.getElementById(plan.reason === FILE_NEEDS_PATH_REASON ? 'instr-flow-file' : 'instr-flow-prompt')?.focus();
  };
  const part = (key: string, name: string, target: string | null, value: string, last = false) => (
    <li className="instr-strip__step" data-part={key}>
      {target === null
        ? <span className="instr-strip__fixed">{name}</span>
        : <DesignButton type="button" className="btn btn-link btn-compact instr-strip__jump" data-jump={target} onClick={(event) => jumpTo(event.currentTarget.ownerDocument, target)}>{name}</DesignButton>}
      <span className="instr-strip__value">{value}</span>
      {last ? null : <span className="instr-strip__sep" aria-hidden="true">›</span>}
    </li>
  );
  const catalogue = playbooks === null ? [] : Object.entries(playbooks);

  return (
    <>
      {!snapshot.loadOk ? <Fatal snapshot={snapshot} /> : null}

      {role === undefined ? null : (
        <div className="instr-strip" data-stage="order">
          <div className="instr-strip__lead">
            <span>What</span>
            <DesignSelect
              className="input select instr-strip__persona"
              aria-label="Persona whose instructions are shown"
              value={role.role}
              options={roles.map((r) => ({ value: r.role, label: roleDisplayName(r.role) }))}
              disabled={disabled}
              onChange={(event) => { setSelected(event.target.value); setRefusal(null); }}
              data-testid="instr-flow-role"
            />
            <span className="mono instr-strip__id">{role.role}</span>
            <span>is told, in this order</span>
          </div>
          {classifier ? (
            <p className="instr-strip__classifier" data-testid="instr-strip-classifier">
              Intent Classifier sorts each task before a run starts. It is told only Rotaris&apos;s own fixed classification prompt; none of
              the parts on this page reach it.
            </p>
          ) : (
            <>
              <ol className="instr-strip__steps" aria-label="What an agent is told, in order">
                {part('role', 'Role prompt', 'instr-role', sourceWord)}
                {part('playbook', 'Playbook', 'playbooks', playbookWord(role.role))}
                {part('files', 'Instruction files', 'instr-files', instructionFilesWord(snapshot, pending))}
                {part('skills', 'Skills', 'instr-skills', skillsWord(skills?.state ?? null, skills?.pending, loaded))}
                {part('note', 'Note about Rotaris\'s own folders', null, 'always', true)}
              </ol>
              <p className="instr-strip__then" data-testid="instr-strip-then">{thenLine(role.role, snapshot.defaultPersona)}</p>
            </>
          )}
        </div>
      )}

      <InstructionsSettings snapshot={snapshot} workspace={workspace} pending={pending} onToggle={onToggle} />

      {!loaded ? (
        <div className="settings__section" data-stage="skills">
          <div className="settings__sect-head"><h2 className="settings__subtitle" id="instr-skills" tabIndex={-1}>Skills</h2></div>
          <p className="text-secondary">Not shown while the configuration does not load.</p>
        </div>
      ) : skills ? <SkillsSettings {...skills} workspace={workspace} /> : null}

      {!loaded ? null : (
        <div className="settings__section" data-stage="role">
          <div className="settings__sect-head">
            <h2 className="settings__subtitle" id="instr-role" tabIndex={-1}>Role prompt</h2>
            {role === undefined || classifier ? null : (
              <Hint about="Role prompt">
                {builtIn
                  ? 'Your text wins over a file; a file wins over the built-in prompt. If the file cannot be read, the built-in prompt is used. Changes reach agents started after Save.'
                  : 'Your text wins over a file. If the file cannot be read, this persona gets no prompt. Changes reach agents started after Save.'}
              </Hint>
            )}
            {role === undefined ? null : (
              <span className="settings__sect-count instr-role__head">
                {roleDisplayName(role.role)} <span className="mono">{role.role}</span> · {classifier ? 'fixed' : sourceWord}
              </span>
            )}
          </div>
          {role === undefined ? (
            <p className="text-secondary" data-testid="instr-flow-empty">
              No role is configured, so there is no prompt to edit. A role is declared in the personas: section of agents.yaml.
            </p>
          ) : classifier ? (
            <p className="text-secondary instr-role__fixed">
              This persona&apos;s prompt is fixed: Rotaris classifies tasks with its own instructions, so no text or file set here is read.
            </p>
          ) : (
            <>
              <div className="instr-role">
                <span className="instr-role__label">Source</span>
                <div>
                  <SegmentedControl
                    label="Prompt source"
                    value={source}
                    options={PROMPT_SOURCES.map((option) => ({ value: option.source, label: option.label, disabled }))}
                    onChange={pressSource}
                  />
                  {refusal === null ? null : <p className="instr-role__refusal" id="instr-flow-refusal" role="note" tabIndex={0} data-testid="instr-flow-refusal">{refusal}</p>}
                </div>
                <label className="instr-role__label" htmlFor="instr-flow-prompt">Your text</label>
                <DesignTextArea
                  id="instr-flow-prompt"
                  className="input mono instr-role__text"
                  rows={4}
                  value={values.systemPrompt ?? ''}
                  placeholder={builtIn && promptSourceOf({ systemPrompt: null, systemPromptFile: values.systemPromptFile }) === 'builtin' ? 'Empty: the built-in prompt is used.' : undefined}
                  aria-describedby={refusedField === 'instr-flow-prompt' ? 'instr-flow-refusal' : undefined}
                  disabled={disabled}
                  onChange={(event) => { setRefusal(null); write(inlineTextChange(role.role, scope, event.target.value)); }}
                  data-testid="instr-flow-prompt"
                />
                <label className="instr-role__label" htmlFor="instr-flow-file">Prompt file</label>
                <div>
                  <DesignInput
                    id="instr-flow-file"
                    className="input mono instr-role__path"
                    value={values.systemPromptFile ?? ''}
                    placeholder={`.rotaris/prompts/${role.role}.md`}
                    aria-describedby={refusedField === 'instr-flow-file' ? 'instr-flow-refusal' : undefined}
                    disabled={disabled}
                    onChange={(event) => { setRefusal(null); write(promptFilePathChange(role.role, scope, event.target.value)); }}
                    data-testid="instr-flow-file"
                  />
                  <p className="instr-role__note">A path relative to the project folder, or absolute. Rotaris does not create or change the file.</p>
                </div>
                <span className="instr-role__label">Model-family variants</span>
                <VariantList
                  key={`${role.role}:${scope}`}
                  values={values.modelFamilyVariants}
                  disabled={disabled}
                  onWrite={(rows) => write(variantsChange(role.role, scope, rows, values.modelFamilyVariants !== null))}
                />
              </div>
              <div className="instr-role__facts">
                <span>Saves to</span>
                <SegmentedControl
                  label="Edit scope"
                  value={scope}
                  options={[{ value: 'workspace', label: 'Workspace' }, { value: 'global', label: 'Global' }]}
                  onChange={(value) => { setScope(value === 'global' ? 'global' : 'workspace'); setRefusal(null); }}
                />
                <span className="mono instr-role__target">{scope === 'global' ? snapshot.files.global ?? 'agents.yaml' : snapshot.files.workspace ?? 'agents.yaml'}</span>
                <span>· {promptReplacesWord(values, builtIn)}</span>
              </div>
            </>
          )}
        </div>
      )}

      <div className="settings__section" data-stage="playbook">
        <div className="settings__sect-head">
          <h2 className="settings__subtitle" id="playbooks" tabIndex={-1}>Playbook</h2>
          <Hint about="Playbook">
            Rotaris picks one variant per slot from the persona, the task type and the model tier. A file in the playbooks folder can reword a variant.
          </Hint>
          {playbooks === null ? null : (
            <span className="settings__sect-count">{catalogue.length === 1 ? '1 slot' : `${catalogue.length} slots`} · one variant each, picked per task</span>
          )}
        </div>
        {playbooks !== null ? catalogue.map(([slot, variants]) => (
          // PD-CONFIG-011 (R-105): reference text, closed until asked for.
          <details key={slot} className="playbooks__slot" aria-label={`Slot ${slot}`}>
            <summary><span className="mono"><i className="ph ph-caret-right" aria-hidden="true" />{slot}</span><span className="text-tertiary">{Object.keys(variants).length === 1 ? '1 variant' : `${Object.keys(variants).length} variants`}</span></summary>
            {Object.entries(variants).map(([variant, text]) => (
              <div key={variant} className="playbooks__variant"><span className="mono text-secondary">{variant}</span><span>{text}</span></div>
            ))}
          </details>
        )) : playbooksError !== null
          ? <p className="text-secondary" role="status">The catalogue could not be read: {playbooksError}.</p>
          : <p className="text-secondary">Reading the catalogue…</p>}
      </div>
    </>
  );
}
