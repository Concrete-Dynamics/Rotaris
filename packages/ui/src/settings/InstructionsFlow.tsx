import { useState, type ReactNode } from 'react';
import type { ConfigSnapshot, InstructionStateName } from '@rotaris/contracts';
import { Button as DesignButton, Input as DesignInput, SegmentedControl, Select as DesignSelect, TextArea as DesignTextArea } from '../design-system/index.js';
import { Hint } from './page.js';
import { InstructionsSettings } from './Inventories.js';
import type { PendingChange, PendingSettings } from './config-state.js';
import {
  INSTRUCTIONS_EDIT_SCOPE, INSTRUCTION_STAGES,
  instructionFileCounts, PROMPT_SOURCE_LABEL, PROMPT_SOURCES, promptReplacementOf, promptSourceOf, promptValuesOf,
  skillPolicySummary, sourcePressPlan, inlineTextChange, promptFilePathChange, variantsChange,
  type InstructionStage, type PromptSource,
} from './instructions-flow.js';

/**
 * PD-CONFIG-017 (R-154): Settings › Instructions draws the flow of the prompt assembly and edits a role's prompt
 * where it enters that flow.
 *
 * The approved direction `04-entwurf` of `docs/design/mockup/settings-instructions/` keeps the ordered flow the
 * `02-run-pipeline` direction drew and seats an edit surface at **stage 1 alone** — the role's own prompt. Everything
 * the other stages state is read off the configuration snapshot or the contract; no stage carries a size, a token
 * count, a lock or an activity mark the snapshot does not hold.
 *
 * **What writes, and where.** Three fields of the selected role — `personas.<role>.system_prompt`,
 * `personas.<role>.system_prompt_file` and `personas.<role>.model_family_variants` (REQ-CONFIG-100) — travel as
 * destination 1's role edits: saved by Save, reverted by Discard, rebased per field across unrelated reloads
 * (REQ-CONFIG-256/417/419), written at the scope the editor shows (REQ-CONFIG-259/463). Stage 3 keeps the per-file
 * switches `PD-WORKSPACE-002` gave it and stage 4 keeps the skill policy `ADR-0063` gave it; the flow moves no control
 * and adds one edit surface.
 *
 * **The empty inline prompt is refused, never silently stored.** The run host reads a falsy `system_prompt` as
 * unstated and falls through to `system_prompt_file`, so a stored empty string would leave this screen drawing
 * "Inline" while the agent received the file. Pressing `Inline` with no text writes nothing and states the reason;
 * emptying the text on purpose removes the inline key, and the field says so.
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
  /** The Skills part of the page, drawn at its stage (ADR-0063); absent draws the stage's policy summary alone. */
  readonly skills?: ReactNode;
  /** REQ-CONFIG-424: with no configuration service the editor is drawn and its controls are disabled. */
  readonly disabled?: boolean;
}

/** One stage's rail and body, the shape every stage of the flow is drawn in. */
function Stage({ stage, index, summary, children }: { readonly stage: InstructionStage; readonly index: number; readonly summary: string; readonly children?: ReactNode }) {
  return (
    <li className={`instr-flow__stage instr-flow__stage--${stage.key}${stage.key === 'memory' ? ' is-reserved' : ''}`} data-stage={stage.key}>
      <span className="instr-flow__rail" aria-hidden="true">
        <span className="instr-flow__node">{index}</span>
        {index < INSTRUCTION_STAGES.length ? <span className="instr-flow__line" /> : null}
      </span>
      <div className="instr-flow__body">
        <div className="instr-flow__head">
          <h3 className="instr-flow__title">{stage.title}</h3>
          <Hint about={stage.title}>{stage.detail}</Hint>
          <span className="instr-flow__badge mono">{summary}</span>
        </div>
        {children}
      </div>
    </li>
  );
}

/**
 * PD-CONFIG-017 clause 6: the variants editor. The map is drawn as the file holds it — the family key as text, its
 * variant editable, one Remove per row — and a draft row adds one. Every edit writes the whole map, because a map is
 * replaced wholesale; removing the last row removes the key unless a lower layer states one, which the parent decides
 * (`variantsChange`).
 */
function VariantList({ values, disabled, onWrite }: {
  readonly values: Readonly<Record<string, string>> | null;
  readonly disabled: boolean;
  readonly onWrite: (rows: readonly { readonly family: string; readonly variant: string }[]) => void;
}) {
  const [draftFamily, setDraftFamily] = useState('');
  const rows = Object.entries(values ?? {}).map(([family, variant]) => ({ family, variant }));
  const writeRows = (next: readonly { readonly family: string; readonly variant: string }[]) => onWrite(next);
  return (
    <div className="instr-flow__variants">
      {rows.map((row) => (
        <div className="instr-flow__variant" key={row.family}>
          <span className="instr-flow__family mono">{row.family}</span>
          <DesignInput
            className="instr-flow__input mono"
            aria-label={`Variant text for ${row.family}`}
            value={row.variant}
            disabled={disabled}
            onChange={(event) => writeRows(rows.map((r) => (r.family === row.family ? { family: r.family, variant: event.target.value } : r)))}
          />
          <DesignButton
            type="button"
            className="btn btn-ghost btn-compact"
            disabled={disabled}
            onClick={() => writeRows(rows.filter((r) => r.family !== row.family))}
          >
            Remove {row.family}
          </DesignButton>
        </div>
      ))}
      <div className="instr-flow__variant">
        <DesignInput
          className="instr-flow__input mono"
          aria-label="New variant family"
          placeholder="family"
          value={draftFamily}
          disabled={disabled}
          onChange={(event) => setDraftFamily(event.target.value)}
        />
        <DesignButton
          type="button"
          className="btn btn-secondary btn-compact"
          disabled={disabled || draftFamily.trim() === ''}
          onClick={() => { writeRows([...rows, { family: draftFamily.trim(), variant: '' }]); setDraftFamily(''); }}
        >
          Add variant
        </DesignButton>
      </div>
      <p className="text-tertiary instr-flow__note">
        A family key such as claude, gpt or gemini, matched case-insensitively as a substring of the resolved model
        (REQ-CONFIG-100).
      </p>
    </div>
  );
}

export function InstructionsFlow(props: InstructionsFlowProps) {
  const { snapshot, workspace, pending, onToggle, settings = null, onChange, skills, disabled = false } = props;
  const roles = snapshot?.roles ?? [];
  const [selected, setSelected] = useState<string>(() => snapshot?.defaultPersona ?? roles[0]?.role ?? '');
  const [scope, setScope] = useState<'workspace' | 'global'>(INSTRUCTIONS_EDIT_SCOPE);
  const [refusal, setRefusal] = useState<string | null>(null);
  const role = roles.find((r) => r.role === selected) ?? roles[0];
  const values = promptValuesOf(role, settings, scope);
  const source = promptSourceOf(values);
  const replacement = promptReplacementOf(values);
  const counts = instructionFileCounts(snapshot, pending);
  const write = (change: PendingChange | null) => { if (change !== null) onChange?.(change); };
  const pressSource = (next: string) => {
    if (role === undefined) return;
    const plan = sourcePressPlan(role.role, scope, values, next as PromptSource);
    setRefusal(plan.reason);
    write(plan.change);
  };

  return (
    <div className="settings__section instr-flow">
      <div className="instr-flow__bar">
        <DesignSelect
          label="Role"
          value={role?.role ?? ''}
          options={roles.map((r) => ({ value: r.role, label: r.role }))}
          disabled={disabled || roles.length === 0}
          onChange={(event) => { setSelected(event.target.value); setRefusal(null); }}
          data-testid="instr-flow-role"
        />
        <SegmentedControl
          label="Edit scope"
          value={scope}
          options={[{ value: 'workspace', label: 'Workspace' }, { value: 'global', label: 'Global' }]}
          onChange={(value) => setScope(value === 'global' ? 'global' : 'workspace')}
        />
        <span className="instr-flow__status" data-testid="instr-flow-status" role="status">
          {values.edited ? 'Unsaved change in stage 1' : 'Stage 1 matches the file'}
        </span>
      </div>

      {roles.length === 0 ? (
        <p className="text-secondary settings__lede" data-testid="instr-flow-empty">
          No role is configured, so there is no prompt to place in the flow. A role is declared in the personas: section of
          agents.yaml.
        </p>
      ) : null}

      <div className="instr-flow__workspace">
        <ol className="instr-flow__stages" aria-label="Stages of the prompt assembly">
          <Stage stage={INSTRUCTION_STAGES[0]!} index={1} summary={source === 'inline' ? 'Inline override' : source === 'file' ? 'Prompt file' : 'Built-in prompt'}>
            <div className="instr-flow__chain">
              {PROMPT_SOURCES.map((option, i) => (
                <span key={option.source} className="instr-flow__chain-step">
                  {i === 0 ? null : <span className="instr-flow__chain-arrow" aria-hidden="true">→</span>}
                  <span className={option.source === source ? 'instr-flow__chain-winner' : 'text-tertiary'}>{option.label}</span>
                </span>
              ))}
              <span className="text-tertiary">· in this order; the last non-empty one wins</span>
            </div>

            <div className="instr-flow__editor">
              <div className="instr-flow__row">
                <span className="instr-flow__label">Prompt source</span>
                <SegmentedControl
                  label="Prompt source"
                  value={source}
                  options={PROMPT_SOURCES.map((option) => ({ value: option.source, label: option.label }))}
                  onChange={pressSource}
                />
              </div>

              <div className="instr-flow__row">
                <label className="instr-flow__label" htmlFor="instr-flow-prompt">System prompt</label>
                <DesignTextArea
                  id="instr-flow-prompt"
                  className="instr-flow__text mono"
                  rows={4}
                  value={values.systemPrompt ?? ''}
                  disabled={disabled || role === undefined}
                  onChange={(event) => { if (role !== undefined) { setRefusal(null); write(inlineTextChange(role.role, scope, event.target.value)); } }}
                  data-testid="instr-flow-prompt"
                />
                <p className="text-tertiary instr-flow__note" data-testid="instr-flow-prompt-state">
                  {source === 'inline'
                    ? 'Inline wins over the prompt file: the file named below is not read while this text stands.'
                    : values.systemPromptFile === null
                      ? 'Empty: the built-in role prompt stands. Typing here sets an inline prompt that wins over the file.'
                      : 'An empty inline prompt is not stored, so the file named below is read.'}
                </p>
              </div>

              <div className="instr-flow__row">
                <label className="instr-flow__label" htmlFor="instr-flow-file">Prompt file</label>
                <DesignInput
                  id="instr-flow-file"
                  className="instr-flow__input mono"
                  value={values.systemPromptFile ?? ''}
                  placeholder=".rotaris/prompts/<role>.md"
                  disabled={disabled || role === undefined}
                  onChange={(event) => { if (role !== undefined) { setRefusal(null); write(promptFilePathChange(role.role, scope, event.target.value)); } }}
                  data-testid="instr-flow-file"
                />
                <p className="text-tertiary instr-flow__note">
                  A path, relative to the project folder or absolute. This screen never reads, creates or deletes the file it names.
                </p>
              </div>

              <div className="instr-flow__row">
                <span className="instr-flow__label">Variants per model family</span>
                <VariantList
                  key={`${role?.role ?? ''}:${scope}`}
                  values={values.modelFamilyVariants}
                  disabled={disabled || role === undefined}
                  onWrite={(rows) => { if (role !== undefined) write(variantsChange(role.role, scope, rows, values.modelFamilyVariants !== null)); }}
                />
                <p className="text-tertiary instr-flow__note" data-testid="instr-flow-variants-note">
                  Stored as <span className="mono">personas.{role?.role ?? '<role>'}.model_family_variants</span> and saved whole. No effect is
                  claimed for it: the loader parses the map and nothing in this build appends a variant to a prompt.
                </p>
              </div>

              {refusal === null ? null : <p className="text-secondary instr-flow__note" role="note" tabIndex={0} data-testid="instr-flow-refusal">{refusal}</p>}

              <div className="instr-flow__foot">
                <span className="text-tertiary instr-flow__note">Stage 1 · a saved change reaches the next agent built; the stages after it follow.</span>
                <DesignButton type="button" className="btn btn-ghost btn-compact" disabled={disabled || role === undefined} onClick={() => pressSource('builtin')}>Back to the built-in prompt</DesignButton>
              </div>
            </div>
          </Stage>

          <Stage stage={INSTRUCTION_STAGES[1]!} index={2} summary={role?.tier === null || role?.tier === undefined ? 'no tier resolved' : `tier ${role.tier}`}>
            <p className="text-secondary instr-flow__note">
              Resolved by role, classified intent and model tier; a workspace or global override in <span className="mono">playbooks/</span> re-words a
              slot. The built-in catalogue is listed on the Personas page.
            </p>
          </Stage>

          <Stage stage={INSTRUCTION_STAGES[2]!} index={3} summary={`${counts.total} ${counts.total === 1 ? 'file' : 'files'} · ${counts.off} off`}>
            <InstructionsSettings snapshot={snapshot} workspace={workspace} pending={pending} onToggle={onToggle} />
          </Stage>

          <Stage stage={INSTRUCTION_STAGES[3]!} index={4} summary={skillPolicySummary(snapshot)}>{skills ?? null}</Stage>

          <Stage stage={INSTRUCTION_STAGES[4]!} index={5} summary="Reserved · not built">
            <p className="text-secondary instr-flow__note" data-testid="instr-flow-memory-note">
              Persona memory holds a place in the context order and is written by the retrospective’s own executor
              (<span className="mono">.rotaris/persona_memory/&lt;persona&gt;.md</span>). Nothing in this build appends it to an agent’s prompt, so
              this stage reserves the place and claims no effect.
            </p>
          </Stage>

          <Stage stage={INSTRUCTION_STAGES[5]!} index={6} summary="last always-active unit · then MCP · then the run override">
            <p className="text-secondary instr-flow__note">
              The product statement naming the application’s own workspace directories is the last always-active context unit
              (<span className="mono">PD-TOOLS-012</span> revision 2). The MCP section (<span className="mono">REQ-MCP-101</span>) and the run override layer
              (<span className="mono">REQ-ORCH-025</span>) follow the role’s instructions where either applies. No control here authors any of them.
            </p>
          </Stage>
        </ol>

        <aside className="instr-flow__panel" aria-label="Relationship of the edited layer">
          <h3 className="instr-flow__panel-title">Relationship of the edited layer</h3>
          <div className="instr-flow__facts">
            <div className="instr-flow__fact"><span className="text-tertiary">Role</span><span className="mono">{role?.role ?? 'none'}</span></div>
            <div className="instr-flow__fact"><span className="text-tertiary">Source</span><span>{PROMPT_SOURCE_LABEL[source]}{values.edited ? ' · unsaved' : ' · as the file states it'}</span></div>
            <div className="instr-flow__fact"><span className="text-tertiary">Replaces</span><span className="mono text-secondary">{replacement.replaces === null ? '—' : replacement.replaces === 'file' ? values.systemPromptFile : 'the built-in role prompt'}</span></div>
            <div className="instr-flow__fact"><span className="text-tertiary">Prompt file</span><span className="mono text-secondary">{values.systemPromptFile ?? 'none'}</span></div>
            <div className="instr-flow__fact"><span className="text-tertiary">Family variant</span><span className="mono text-secondary">{Object.entries(values.modelFamilyVariants ?? {})[0]?.join(' → ') ?? 'none'}</span></div>
            <div className="instr-flow__fact"><span className="text-tertiary">Written at</span><span className="mono text-secondary">{scope} · {scope === 'global' ? snapshot?.files.global ?? 'agents.yaml' : snapshot?.files.workspace ?? 'agents.yaml'}</span></div>
          </div>
          <Hint about="Relationship of the edited layer">
            A prompt file is read only while the inline prompt is empty (REQ-CONFIG-100, the run host’s own rule). The variants map is
            stored and nothing reads it in this build.
          </Hint>
        </aside>
      </div>
    </div>
  );
}
