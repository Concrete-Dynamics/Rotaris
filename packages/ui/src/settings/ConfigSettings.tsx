import { useMemo, useRef, useState, type ReactNode } from 'react';
import { Hint, Origin, SettingsTitle, type ValueOrigin } from './page.js';
import { CIRCUIT_BREAKER_ESCALATION_NAMES, CIRCUIT_BREAKER_REVIEW_MODE_NAMES, DELEGATION_STRATEGY_NAMES, DEPTH_STEPS, MONEY_STOPS, UNLIMITED_DEPTH_FROM, PERMISSION_PRESETS, RUN_START_MODE_NAMES, slotStandInOf, type ConfigSnapshot, type ConfinementVerdict, type EditableSlotName, type ModelSlotName, type ProviderRow, type ModeComparison } from '@rotaris/contracts';
import { ORIGIN_WORDS } from '../design-system/origin.js';
import { authenticatePress, authenticateWords, ProvidersCard, providerStateTone, statesSignIn, type ProvidersCardProps } from './Providers.js';
import { providerOrder, providerUses, SLOT_DETAILS, SLOT_LABELS, slotPurpose, slotRepair, tierPersonas, type SlotRepair } from './model-uses.js';
import { roleDisplayName } from './persona-names.js';
import { STRATEGY_HINTS, STRATEGY_LABELS } from '../strategy-labels.js';
import { ADVISOR_USES_RANGE, REVIEW_INTERVAL_RANGE, CHILD_TIMEOUT_MINUTES, clampedNumberCommit, clampedNumberEdit, clampForDisplay, COMPRESSION_THRESHOLD_RANGE, FAN_OUT_RANGE, ITERATION_CAP_RANGE, PER_AGENT_TIMEOUT_LABEL, RUNTIME_CATEGORY_LABEL, IMPROVEMENT_TIMEOUT_SECONDS, improvementTimeoutForDisplay, effectiveSlot, offeredForModel, pendingFrom, type EffectiveSlot, reasoningChoice, reasoningModelKey, roleReasoningOptions, scopeCellOf, slotModelPick, type NumberRange, storedImprovementTimeoutNote, storedSecondsDescription, storedTimeoutNote, timeoutMinutesForDisplay, timeoutSecondsFromInput, type PendingChange, type PendingSettings } from './config-state.js';
import { SecurityPolicy } from './SecurityPolicy.js';
import { DelegationRoster } from './DelegationRoster.js'; // PD-CONFIG-016
import { DictationSettings } from './DictationSettings.js';
import { Button as DesignButton, Card as DesignCard, Input as DesignInput, SearchableSelect as DesignSearchableSelect, Select as DesignSelect, StepSlider as DesignStepSlider, Table as DesignTable } from '../design-system/index.js';
import { Confirm } from './Confirm.js';
import { MONEY_SETTINGS_EXPLANATION, MONEY_SLIDER_STEPS, moneyStopIndex } from '../MoneySlider.js'; // PD-ORCH-021

export { Confirm };

/**
 * The three configuration categories (structure from docs/spec, language from docs/design/system):
 * Models (REQ-CONFIG-329..335), Personas (REQ-CONFIG-336..341), Runtime (REQ-CONFIG-320..328, 471), and the
 * save bar (REQ-CONFIG-270, 279..285). Every control defers to Save except the advanced card's diagnostics
 * toggle, which writes per field at once (REQ-CONFIG-471). Nothing here names a file: the host commits
 * (REQ-CONFIG-279).
 *
 * **REQ-CONFIG-270 was met for three categories and asks for all thirteen.** The bar used to be rendered
 * inside Models, Personas and Runtime, so it left the screen whenever the user did — and Part AG's Display
 * category is a fourth that commits by Save. `SettingsView` now renders it once, above the category body,
 * where no category's own content can push it out of view; that is the requirement's own wording.
 */
/** PD-CONFIG-015 revision 2 §1: the run host's answer to `permissions.modes` as a window holds it — asked, answered or refused. */
export type ModeComparisonRead =
  | { readonly state: 'reading' }
  | { readonly state: 'read'; readonly comparison: ModeComparison }
  | { readonly state: 'refused'; readonly reason: string };

export interface ConfigSettingsProps {
  readonly snapshot: ConfigSnapshot | null;
  readonly pending: PendingSettings | null;
  readonly dirty: boolean;
  readonly loading: boolean;
  readonly error: string | null;
  /** REQ-CONFIG-281: with no configuration service a dirty form can be discarded but never saved. */
  readonly serviceAvailable: boolean;
  readonly onChange: (change: PendingChange) => void;
  readonly onSave: () => Promise<{ ok: true } | { ok: false; reason: string }>;
  readonly onDiscard: () => void;
  /** REQ-CONFIG-441: the immediate per-field write into a scope. */
  readonly onSetField: (scope: 'workspace' | 'global', patch: Record<string, unknown>) => Promise<{ ok: true } | { ok: false; reason: string }>;
  /**
   * REQ-CONFIG-329: the providers card's rows and actions, owned by the renderer root (main answers its commands). Models
   * draws the card, since what the models use orders it (PD-CONFIG-002 revision 2).
   */
  readonly providers?: ProvidersCardProps | undefined;
  /**
   * PD-CONFIG-010: the dictation endpoint's credential field, owned by the renderer root (main answers its commands). It
   * stands inside the Dictation section's endpoint block, between the model and the language.
   */
  readonly dictationCredential?: ReactNode;
  /**
   * ADR-0022 / REQ-SANDBOX-116: the availability verdict the runtime section's label shows, and
   * REQ-SANDBOX-129's re-check beside it. `null` means no verdict has arrived yet; the probe runs in
   * the run host, off this thread, so the label says so rather than blocking.
   */
  readonly confinement?: ConfinementVerdict | null;
  readonly onRecheckConfinement?: (() => Promise<void>) | undefined;
  /** PD-CONFIG-015 revision 2 §1: the run host's comparison of the three modes, and the ask Permissions makes when it opens. */
  readonly permissionModes?: ModeComparisonRead | undefined;
  readonly onReadPermissionModes?: (() => void) | undefined;
  /**
   * PD-ORCH-003: the followed session holds an approved release, so its runs start without the plan gate whatever the
   * run-start mode says. The Runtime category states it beside the mode, so the control never reads as promising a
   * gate that will not open. Absent or false when no session is followed or the followed one holds none.
   */
  readonly planReleased?: boolean | undefined;
}

/**
 * REQ-ORCH-152 / REQ-CONFIG-320 / PD-ORCH-003: the words under the Runtime category's run-start mode selector. Until
 * 2026-09-29 they said "The plan gate itself is not built in this version", which ADR-0062 had made false; they now say
 * what `plan` does (REQ-ORCH-153's hold, and its answer-group exemption), and for a released session that it is
 * released and which control re-arms it. The selector here defers to Save and re-arms nothing, so the hint names the
 * composer's control, where choosing `plan` IS the re-arm (`setRunStartMode`); OQ-137 records that reading.
 */
export function runStartModeHint(planReleased: boolean): string {
  const base = 'Applies from the next run. With plan, a run writes a plan and waits at the plan gate for your answer before it changes anything; a question or an exploration is not held.';
  if (!planReleased) return base;
  return `${base} This session is released: a plan was approved in it, so its runs start without the gate whatever this setting says. Choose Plan first on the composer's run-start control to plan its next run again.`;
}

type Outcome = { ok: true } | { ok: false; reason: string };

/**
 * Save and Discard leave the page with the edits they acted on, and the focus they held would fall to the document: it
 * goes to the title of the page the bar stands on (PD-CONFIG-012).
 */
export function focusPageHeading(bar: Element | null): void {
  bar?.closest('.settings__body')?.querySelector<HTMLElement>('h1')?.focus();
}

/** REQ-CONFIG-270/280..283: visible from every category; the state in words, colour only reinforcing it. */
export function SaveBar({ dirty, serviceAvailable, onSave, onDiscard }: Pick<ConfigSettingsProps, 'dirty' | 'serviceAvailable' | 'onSave' | 'onDiscard'>) {
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const self = useRef<HTMLDivElement>(null);
  const save = async () => {
    setSaving(true);
    const r = await onSave();
    setSaving(false);
    setFailure(r.ok ? null : r.reason);
    if (r.ok) focusPageHeading(self.current);
  };
  return (
    <div ref={self} className="save-bar" role="group" aria-label="Settings save status and actions">
      <span className={`save-bar__status${dirty ? ' is-dirty' : ''}`} role="status" aria-label="Settings save status">{dirty ? 'Unsaved changes' : 'All changes saved'}</span>
      {dirty && serviceAvailable && <DesignButton type="button" className="btn btn-primary btn-compact" disabled={saving} onClick={() => { void save(); }}>{saving ? 'Saving…' : 'Save'}</DesignButton>}
      {dirty && <DesignButton type="button" className="btn btn-secondary btn-compact" onClick={() => { onDiscard(); focusPageHeading(self.current); }}>Discard</DesignButton>}
      {!serviceAvailable && dirty && <span className="text-secondary settings__hint">Settings are read-only in the current mode; changes can be discarded but not saved.</span>}
      {failure && <span className="composer__error" role="alert">Save failed: {failure} <DesignButton type="button" className="btn btn-link" onClick={() => { void save(); }}>Retry</DesignButton></span>}
    </div>
  );
}

const LEVEL_LABELS: Readonly<Record<string, string>> = { auto: 'Auto (stored)', low: 'Low', medium: 'Medium', high: 'High', max: 'Max', default: 'Default (inherit)', provider_default: 'Provider default' };

/**
 * REQ-CONFIG-478: the fatal load's report, drawn in place of a category's controls. Exported since 2026-10-14 for the Skills
 * category, whose policy is configuration too (OQ-279: the configuration is unloaded, not defaulted).
 */
export function Fatal({ snapshot }: { snapshot: ConfigSnapshot }) {
  return (
    <DesignCard className="card settings__fatal" role="alert">
      <div className="card-kicker">Configuration could not be loaded</div>
      <p className="card-body">{snapshot.fatal}</p>
      <p className="card-meta">Workspace file: <code className="mono">{snapshot.files.workspace}</code> · Global file: <code className="mono">{snapshot.files.global}</code></p>
    </DesignCard>
  );
}

/** PD-CONFIG-020: the words a slot's origin line says, and after a removal what applies once Save has run. */
const SLOT_ORIGIN_WORDS = { workspace: 'Workspace override', global: 'Global override', discovered: 'Discovered' } as const;
function afterSaveSuffix(after: EffectiveSlot): string {
  if (after.follows !== null) return ` (Inherited from ${SLOT_LABELS[after.follows]})`;
  return after.origin === 'default' ? '' : ` (${SLOT_ORIGIN_WORDS[after.origin]})`;
}

/**
 * PD-CONFIG-020 clause 4: under a slot's model, the repair its provider row's health asks for — the row's own sign-in
 * action, or the picker where no provider serves the model.
 */
function SlotRepairLine({ slot, repair, onAuthenticate }: { readonly slot: EditableSlotName; readonly repair: SlotRepair; readonly onAuthenticate: (row: ProviderRow) => void }) {
  const state = repair.kind === 'no-provider' ? 'error' : repair.kind;
  const tone = providerStateTone(state);
  const words = repair.kind === 'no-provider' ? 'No provider serves this model' : repair.kind === 'checking' ? 'Checking…' : repair.kind === 'error' ? 'Error' : 'Not authenticated';
  const act = repair.kind === 'unauthenticated' ? 'Authenticate' : repair.kind === 'error' ? authenticateWords(repair.row).text : null;
  return (
    <div className="settings__slot-repair" data-repair={repair.kind} style={{ color: tone.word }}>
      <span className="provider-row__dot" aria-hidden="true" style={{ background: tone.dot }} />
      <span>{words}</span>
      {repair.kind === 'no-provider' && <DesignButton type="button" className="btn btn-link btn-compact" aria-label={`Choose a model for ${SLOT_LABELS[slot]}`} onClick={(e) => e.currentTarget.closest('td')?.querySelector<HTMLElement>('.settings__assignment-picker')?.focus()}>Choose a model</DesignButton>}
      {act !== null && repair.kind !== 'no-provider' && <DesignButton type="button" className="btn btn-link btn-compact" aria-label={`${act} ${repair.row.displayName} for ${SLOT_LABELS[slot]}`} onClick={() => onAuthenticate(repair.row)}>{act}</DesignButton>}
    </div>
  );
}

const SLOT_GROUPS: readonly { readonly name: string; readonly slots: readonly EditableSlotName[] }[] = [
  { name: 'Persona tiers', slots: ['large_model', 'medium_model', 'small_model'] },
  { name: 'Background work', slots: ['fallback_model', 'default_summary_model', 'improvement_collector_model', 'retrospective_model', 'advisor_model'] },
];

/**
 * REQ-CONFIG-329..335, PD-CONFIG-020 and PD-CONFIG-002 revision 2: the providers the models use, then the eight slots by
 * their job in two groups — slot, model, reasoning strength; "Provider default" for unset; a stored `auto` under its own label.
 */
export function ModelsSettings(props: ConfigSettingsProps) {
  const { snapshot, pending, onChange } = props;
  const slotsHeading = useRef<HTMLHeadingElement>(null);
  // PD-CONFIG-002 revision 2: the order is the configuration's as read — at mount, after Save, after a reload — never a pending edit's.
  const used = useMemo(() => (snapshot === null ? [] : providerOrder(providerUses(snapshot, pendingFrom(snapshot)))), [snapshot]);
  const [keyRequest, setKeyRequest] = useState<{ readonly id: string; readonly seq: number } | null>(null);
  if (!snapshot || !pending) return <p className="text-secondary">{props.loading ? 'Reading the configuration…' : props.error ?? 'No configuration service.'}</p>;
  if (!snapshot.loadOk) return <Fatal snapshot={snapshot} />;
  const slotOf = (slot: ModelSlotName) => snapshot.slots.find((s) => s.slot === slot);
  const providers = props.providers;
  // A list still being read the first time, or one that failed, holds no row to name as missing.
  const rows = providers !== undefined && providers.error === null && (!providers.loading || providers.rows.length > 0) ? providers.rows : null;
  // PD-CONFIG-020 clause 4: the slot's repair presses the provider row's own Authenticate.
  const authenticate = (row: ProviderRow) => {
    if (authenticatePress(row).kind === 'flow') providers?.onReauthenticate(row.id);
    else setKeyRequest((r) => ({ id: row.id, seq: (r?.seq ?? 0) + 1 }));
  };
  const jumpToSlots = () => {
    slotsHeading.current?.focus({ preventScroll: true });
    slotsHeading.current?.scrollIntoView({ block: 'start', inline: 'nearest' });
  };
  // PD-CONFIG-020 clause 5: a reference that says only that a model's sign-in provider is not authenticated is answered at
  // that provider's row, where the card lists it as used and not signed in; every other keeps its place and its words.
  const answeredAt = (message: string): boolean => {
    const provider = snapshot.signInReferences?.[message];
    const row = provider === undefined || rows === null ? undefined : rows.find((r) => r.id === provider);
    return row !== undefined && statesSignIn(row, used);
  };
  const references = snapshot.referential.filter((m) => !answeredAt(m));
  return (
    <div className="settings__section">
      <SettingsTitle>Models</SettingsTitle>
      {references.length > 0 && (
        <DesignCard className="card settings__referential" role="status">
          <div className="card-kicker">Unresolved references</div>
          <ul className="card-body">{references.map((m) => <li key={m}>{m}</li>)}</ul>
        </DesignCard>
      )}
      {/*
        * PD-CONFIG-011 (R-105): the providers stand first. A slot can only name a model a provider serves, and the
        * notice that sends a user here ("No model provider is authenticated yet") is about the providers; under the
        * seven slot rows they began 470 px down the page at 1400x900 and below the fold at the minimum window.
        */}
      {providers === undefined
        ? <p className="text-secondary">The provider list is not available in this window.</p>
        : <ProvidersCard {...providers} used={used} uses={providerUses(snapshot, pending)} onJumpToSlots={jumpToSlots} keyRequest={keyRequest} />}
      <h2 className="settings__heading" id="model-slots-heading" ref={slotsHeading} tabIndex={-1}>Model slots</h2>
      <DesignTable className="table settings__grid settings__slots" aria-label="Model slots">
        <colgroup><col className="settings__slot-column" /><col /><col className="settings__strength-column" /></colgroup>
        <thead><tr><th scope="col">Slot</th><th scope="col">Model</th><th scope="col">Reasoning strength</th></tr></thead>
        {SLOT_GROUPS.map((group) => (
          <tbody key={group.name}>
            <tr className="settings__slot-group"><th scope="rowgroup" colSpan={3}>{group.name}</th></tr>
            {group.slots.map((slot) => {
              const view = slotOf(slot);
              const value = pending.slots[slot] ?? '';
              const thinking = pending.slotThinking[slot];
              const options = snapshot.models.includes(value) || value === '' ? snapshot.models : [value, ...snapshot.models];
              // PD-CONFIG-020 clause 2: the slot as Save would leave it — its pick, its removal, or the stand-in it follows.
              const after = effectiveSlot(slot, snapshot, pending);
              const shown = value === '' ? view?.value ?? null : value;
              // REQ-CONFIG-332: the levels THIS model offers, from the catalog and nowhere else — the projection the
              // snapshot carries (`modelReasoning`; `auto` never among them). The model in effect is the slot's as Save
              // would leave it. A stored level the model no longer offers is appended under its own name and shown as the
              // selection (REQ-CONFIG-093/254/332); a model offering none leaves the unset entry alone, disabled, with the
              // tooltip REQ-CONFIG-332 fixes.
              const offered = offeredForModel(snapshot, after.model);
              const choice = reasoningChoice(offered, thinking);
              const cleared = pending.clearedThinking[slot];
              const clearedNote = cleared === undefined ? null : `The reasoning strength ${LEVEL_LABELS[cleared] ?? cleared} was cleared because the newly chosen model does not offer it.`;
              // PD-CONFIG-020 clause 2: a stand-in's change never clears a dependant's stored level (REQ-CONFIG-334); the row says so.
              const unoffered = after.follows !== null && after.model !== null && thinking != null && thinking !== '' && thinking !== 'auto' && !offered.includes(thinking)
                ? `Stored strength ${LEVEL_LABELS[thinking] ?? thinking} is not offered by ${after.model}.` : null;
              const description = [
                `Sets the reasoning or thinking strength used by ${slot}'s model.`,
                ...(choice.editable ? [] : [`${slot}'s model exposes no configurable thinking strength.`]),
                ...(clearedNote === null ? [] : [clearedNote]),
                ...(unoffered === null ? [] : [unoffered]),
              ].join(' ');
              const reasoningFollows = after.follows !== null && slotStandInOf(slot)?.reasoning === true;
              const removed = pending.removedSlots.includes(slot);
              const repair = slotRepair(after.model, snapshot, rows);
              const names = slot === 'large_model' || slot === 'medium_model' || slot === 'small_model' ? tierPersonas(snapshot, slot) : [];
              const detail = SLOT_DETAILS[slot];
              // PD-CONFIG-020 clause 2: "Leave as configured" names what it leaves in the opened list; closed, the picker shows
              // that model alone, and the origin line beneath says where it comes from.
              const kept = shown ?? (after.follows !== null ? after.model : null);
              return (
                <tr key={slot} data-slot={slot}>
                  {/* PD-CONFIG-020: two lines, the name with its key and the purpose; the explanation only while the page explains. */}
                  <th scope="row" className="settings__assignment-name">
                    <span className="settings__slot-name"><span className="settings__slot-label">{SLOT_LABELS[slot]}</span><span className="mono settings__slot-key">{slot}</span></span>
                    <span className="settings__slot-what">{slotPurpose(slot, snapshot)}</span>
                    {detail !== undefined && <span className="settings__slot-what settings__lede">{detail}</span>}
                    {names.length > 0 && <span className="settings__slot-what settings__lede">{names.map((r, i) => <span key={r.role}>{`${i > 0 ? ', ' : ''}${roleDisplayName(r.role)} `}<span className="mono settings__slot-key">{r.role}</span></span>)}</span>}
                  </th>
                  <td data-field-state={view?.origin === 'workspace' || view?.origin === 'global' || shown !== (view?.value ?? null) ? 'explicit' : 'default'}>
                    <DesignSearchableSelect
                      className="input settings__assignment-picker"
                      ariaLabel={`Model for ${slot}`}
                      value={value}
                      options={[{ value: '', label: `Leave as configured${kept !== null ? ` (${kept})` : ''}` }, ...options.map((m) => ({ value: m, label: m }))]}
                      closedLabel={value === '' && kept !== null ? kept : undefined}
                      onChange={(next) => {
                        const picked = next === '' ? null : next;
                        // REQ-CONFIG-334: the levels the NEWLY chosen model offers decide whether the stored strength is cleared.
                        const offeredNext = offeredForModel(snapshot, picked ?? view?.value ?? null);
                        onChange(slotModelPick(slot, picked, view?.value ?? null, pending.slots[slot], offeredNext, thinking));
                      }}
                    />
                    {/* PD-CONFIG-020 clauses 2 and 3: under the picker, where the model comes from, or what applies after Save. */}
                    {removed ? (
                      <span className="settings__slot-origin is-pending" data-origin-line="model">
                        {`Workspace override removed${pending.removableSlots[slot]?.withReasoning === true ? ', with its reasoning' : ''}. After Save: ${after.model ?? 'no model'}${afterSaveSuffix(after)}`}
                        <DesignButton type="button" className="btn btn-link btn-compact" aria-label={`Undo removing the override: ${slot}`} onClick={() => onChange({ kind: 'slotRemoval', slot, removed: false })}>Undo</DesignButton>
                      </span>
                    ) : after.follows !== null ? (
                      <span className="settings__slot-origin" data-origin-line="model">{`Inherited from ${SLOT_LABELS[after.follows]}`}</span>
                    ) : after.origin === 'workspace' || after.origin === 'global' ? (
                      <span className="settings__slot-origin" data-origin-line="model">
                        <i className={`ph ${ORIGIN_WORDS[after.origin].glyph}`} aria-hidden="true" />{SLOT_ORIGIN_WORDS[after.origin]}
                        {pending.removableSlots[slot] !== undefined && <DesignButton type="button" className="btn btn-ghost btn-compact" aria-label={`Remove override: ${slot}`} onClick={() => onChange({ kind: 'slotRemoval', slot, removed: true })}>Remove override</DesignButton>}
                      </span>
                    ) : after.origin === 'discovered' ? <span className="settings__slot-origin" data-origin-line="model">{SLOT_ORIGIN_WORDS.discovered}</span> : null}
                    {repair !== null && <SlotRepairLine slot={slot} repair={repair} onAuthenticate={authenticate} />}
                  </td>
                  {reasoningFollows && after.follows !== null ? (
                    <td data-field-state="default">
                      <span className="settings__slot-level">{LEVEL_LABELS[after.thinking ?? 'provider_default'] ?? after.thinking}</span>
                      <span className="settings__slot-origin">{`Inherited from ${SLOT_LABELS[after.follows]}`}</span>
                    </td>
                  ) : (
                    <td data-field-state={thinking == null || thinking === '' ? 'default' : 'explicit'}>
                      <DesignSelect className="input select settings__assignment-reasoning" aria-label={`Reasoning strength for ${slot}`} aria-description={description} value={choice.selection} disabled={!choice.editable} title={choice.editable ? undefined : 'This model exposes no configurable thinking strength.'} onChange={(e) => onChange({ kind: 'slotThinking', slot, value: e.currentTarget.value === '' ? null : e.currentTarget.value })}>
                        <option value="">Provider default</option>
                        {choice.levels.map((l) => <option key={l} value={l}>{LEVEL_LABELS[l] ?? l}</option>)}
                      </DesignSelect>
                      {clearedNote !== null && <span className="text-secondary settings__hint" data-testid={`reasoning-cleared-${slot}`}>{clearedNote}</span>}
                      {unoffered !== null && <span className="text-secondary settings__hint">{unoffered}</span>}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        ))}
      </DesignTable>
      <DictationSettings value={pending.dictation} onChange={onChange} credential={props.dictationCredential} />
    </div>
  );
}

const SCOPE_LABELS = { workspace: 'Workspace', global: 'Global' } as const;

function PersonaFieldScope({ label, field, savedOrigin, pendingLabel, onUnset }: {
  readonly label: string;
  readonly field: ReturnType<typeof scopeCellOf>['model'];
  readonly savedOrigin: ReturnType<typeof scopeCellOf>['model']['origin'];
  readonly pendingLabel: string | null;
  readonly onUnset: () => void;
}) {
  return (
    <div className="settings__scope-field" data-origin={field.origin} data-pending={pendingLabel !== null ? '' : undefined}>
      <div className="settings__scope-source">
        <span className="settings__scope-word">{label.toLowerCase()}: <span className="text-secondary">{field.origin}{field.origin === 'default' && savedOrigin !== 'default' ? ' (pending unset)' : ''}</span></span>
        <Origin of={field.origin === 'workspace' || field.origin === 'global' ? field.origin : 'default'} />
        {field.offerUnset && <DesignButton type="button" className="btn btn-ghost btn-compact settings__glyph ph ph-arrow-counter-clockwise" aria-label={field.unsetLabel} title={`${field.unsetLabel}. Fall back to the lower-precedence value.`} onClick={onUnset}>Unset</DesignButton>}
      </div>
      {pendingLabel !== null && <div className="text-secondary">{label}: {pendingLabel}</div>}
    </div>
  );
}

/** REQ-CONFIG-336..341: the edit-scope selector and the five-column ledger, with Unset at the edited origin only. */
export function PersonasSettings(props: ConfigSettingsProps & { readonly children?: React.ReactNode }) {
  const { snapshot, pending, onChange } = props;
  const [scope, setScope] = useState<'workspace' | 'global'>('workspace');
  const [query, setQuery] = useState('');
  const filterInput = useRef<HTMLInputElement>(null);
  if (!snapshot || !pending) return <p className="text-secondary">{props.loading ? 'Reading the configuration…' : props.error ?? 'No configuration service.'}</p>;
  if (!snapshot.loadOk) return <Fatal snapshot={snapshot} />;
  const slotNames = ['small_model', 'medium_model', 'large_model'];
  // REQ-CONFIG-339: slot names first, then every catalogue model not also a slot name.
  const modelOptions = [...slotNames, ...snapshot.models.filter((m) => !slotNames.includes(m))];
  const term = query.trim().toLowerCase();
  const roles = snapshot.roles.filter((r) => r.role.toLowerCase().includes(term));
  const filterStatus = term === '' ? '' : roles.length === 0 ? 'No matching personas.' : `${roles.length} of ${snapshot.roles.length} personas`;
  return (
    <div className="settings__section">
      <SettingsTitle>Personas</SettingsTitle>
      <div className="settings__persona-toolbar">
        <div className="settings__action settings__persona-scope">
          <label htmlFor="persona-scope">Edit scope</label>
          <DesignSelect id="persona-scope" className="input select" aria-label="Edit scope" aria-description="Settles whether edits to a role's model and reasoning are recorded for this workspace or for the user as a whole." value={scope} onChange={(e) => setScope(e.currentTarget.value as 'workspace' | 'global')}>
            <option value="workspace">Workspace</option>
            <option value="global">Global</option>
          </DesignSelect>
          <Hint about="Edit scope">Switching scope copies nothing. Scope in the table shows where the value comes from; Edit scope is where you write.</Hint>
        </div>
        <div className="settings__persona-filter">
          <label htmlFor="persona-filter">Filter personas</label>
          <div className="settings__find settings__persona-filter-field">
            <i className="ph ph-magnifying-glass" aria-hidden="true" />
            <DesignInput id="persona-filter" ref={filterInput} className="input settings__find-input" type="search" placeholder="Persona name" autoComplete="off" spellCheck={false} aria-controls="persona-roles" value={query} onChange={(e) => setQuery(e.currentTarget.value)} />
            {query !== '' && <DesignButton type="button" className="btn btn-ghost btn-icon btn-compact settings__clear-find" aria-label="Clear persona filter" title="Clear persona filter" onClick={() => { setQuery(''); filterInput.current?.focus(); }}><i className="ph ph-x" aria-hidden="true" /></DesignButton>}
          </div>
        </div>
      </div>
      <div className="settings__persona-results text-secondary" role="status">{filterStatus}</div>
      <DesignTable id="persona-roles" className="table settings__grid settings__roles" aria-label="Roles">
        <colgroup><col className="settings__persona-column" /><col /><col className="settings__reasoning-column" /><col className="settings__scope-column" /><col className="settings__tools-column" /></colgroup>
        <thead><tr><th scope="col">Persona</th><th scope="col">Model</th><th scope="col">Reasoning</th><th scope="col">Scope</th><th scope="col">Tools</th></tr></thead>
        <tbody>
          {roles.map((r) => {
            // REQ-CONFIG-259/341: the controls show the pending edit made at the selected scope; switching scope shows that scope's values.
            const roleEdits = pending.roles[r.role];
            const edit = roleEdits?.[scope];
            const model = edit?.unsetModel ? '' : edit?.model !== undefined ? edit.model ?? '' : r.rawModel ?? '';
            const thinking = edit?.unsetThinking ? 'default' : edit?.thinking !== undefined ? edit.thinking ?? 'default' : r.rawThinking ?? 'default';
            // REQ-CONFIG-340: `default`, then `provider_default`, then the RESOLVED model's own levels (through the slot map
            // first, so a role pointing at a tier gets that tier's model's levels), then the stored value appended when not
            // already present — an unrecognized stored value is preserved, not dropped.
            const displayedModel = model === '' ? r.effectiveModel : model;
            const levels = roleReasoningOptions(offeredForModel(snapshot, reasoningModelKey(snapshot, displayedModel)), thinking);
            const cell = scopeCellOf(r, pending, scope);
            const modelRemoval = edit?.unsetModel === true || edit?.model === null;
            const modelPending = modelRemoval ? 'Unset on save' : edit?.model !== undefined ? 'Changed' : null;
            const reasoningPending = edit?.unsetThinking ? 'Unset on save' : edit?.thinking !== undefined ? 'Changed' : null;
            // REQ-CONFIG-341: a winning Global override can fall back to the built-in tier (discovery sets slots, not
            // persona assignments). The snapshot does not report a shadowed Global assignment under a Workspace one.
            const defaultTier = scope === 'global' && r.modelOrigin === 'global' && !roleEdits?.workspace?.model
              ? r.builtInDefault : null;
            const modelChoiceLabel = modelRemoval && defaultTier === null ? 'Unset on save'
              : defaultTier !== null ? `Unset (${defaultTier})`
              : r.inherited ? `Inherited (${r.effectiveModel})` : 'Unset';
            return (
              <tr key={r.role}>
                <th scope="row" className="mono settings__assignment-name">{r.role}</th>
                <td data-field-state={model === '' ? 'default' : 'explicit'}>
                  <DesignSearchableSelect
                    className="input settings__assignment-picker"
                    ariaLabel={`Model for ${r.role}`}
                    aria-description={modelRemoval && defaultTier === null ? 'Unset on save. The model used after save is not previewed.' : model === '' ? modelChoiceLabel : model}
                    value={model}
                    options={[{ value: '', label: modelChoiceLabel }, ...modelOptions.map((m) => ({ value: m, label: m }))]}
                    onChange={(next) => onChange({ kind: 'role', role: r.role, scope, model: next === '' ? null : next })}
                  />
                  {modelRemoval && defaultTier === null && <span className="settings__assignment-note text-secondary">Fallback not previewed</span>}
                </td>
                <td data-field-state={thinking === 'default' && (edit?.unsetThinking || (cell.reasoning.origin === 'default' && edit?.thinking === undefined)) ? 'default' : 'explicit'}>
                  <DesignSelect className="input select settings__assignment-reasoning" aria-label={`Reasoning for ${r.role}`} value={thinking} onChange={(e) => onChange({ kind: 'role', role: r.role, scope, thinking: e.currentTarget.value })}>
                    {levels.map((l) => <option key={l} value={l}>{LEVEL_LABELS[l] ?? l}</option>)}
                  </DesignSelect>
                </td>
                <td className="settings__scope">
                  <PersonaFieldScope label="Model" field={cell.model} savedOrigin={r.modelOrigin} pendingLabel={modelPending === null ? null : `${modelPending} · ${SCOPE_LABELS[scope]}`} onUnset={() => onChange({ kind: 'role', role: r.role, scope, unsetModel: true })} />
                  <PersonaFieldScope label="Reasoning" field={cell.reasoning} savedOrigin={r.thinkingOrigin} pendingLabel={reasoningPending === null ? null : `${reasoningPending} · ${SCOPE_LABELS[scope]}`} onUnset={() => onChange({ kind: 'role', role: r.role, scope, unsetThinking: true })} />
                </td>
                <td className="text-secondary settings__tools">{r.tools.join(', ') || '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </DesignTable>
      {props.children}
    </div>
  );
}

export function Toggle({ id, label, hint, on, onChange, disabled, testId, origin = 'default' }: { id: string; label: string; hint: string; on: boolean; onChange: (v: boolean) => void; disabled?: boolean; testId?: string; origin?: ValueOrigin }) {
  return (
    <div className="settings__action">
      <span id={`${id}-label`}>{label}</span>
      {/* REQ-CONFIG-323: the accessible description states enabled or disabled and is regenerated on every change. */}
      <DesignButton type="button" className={`toggle${on ? ' is-on' : ''}`} role="switch" aria-labelledby={`${id}-label`} aria-description={`${label} is ${on ? 'enabled' : 'disabled'}.`} aria-checked={on} disabled={disabled} onClick={() => onChange(!on)} {...(testId ? { 'data-testid': testId, 'data-on': on ? 'true' : 'false' } : {})} />
      <Origin of={origin} /><Hint about={label}>{hint}</Hint>
    </div>
  );
}

/**
 * A Settings number field clamped at the widget (REQ-CONFIG-322, REQ-CONFIG-325, PD-CONFIG-003 and its revision 2). It shows
 * `shown` — the stored value clamped for display (REQ-CONFIG-446) — until a keystroke makes text that is not a whole number
 * within the range; that text is held as the field's draft, never committed, and clamped into the range when the field loses
 * focus (`clampedNumberEdit`, `clampedNumberCommit`). Every in-range value can be typed and no out-of-range one can be saved.
 * The improvement analysis timeout's draft-until-blur pattern, shared by every number field since fin34
 * (`docs/archive/defects/a-settings-number-field-clamps-every-keystroke-so-some-values-cannot-be-typed.md`).
 *
 * A typed value reaches `onCommit` from the native `input` event (`onInput`), never from React's `onChange`: React raises no
 * change for a value equal to the one the input already holds, so a person who selected a stored value the field shows clamped
 * (3 s shown as `1` minute) and typed the same `1` over it had entered nothing — the bar stayed clean and the stored 3 s
 * stood. PD-CONFIG-003 stores "a user's entry", and an entry typed over the same digits is one, so it is committed like
 * any other (`docs/archive/defects/a-runtime-number-field-ignores-a-value-typed-over-the-same-clamped-digits.md`, 2026-10-14).
 * That reading is ruled under OQ-301 (R-072).
 */
/**
 * PD-ORCH-019 clause 4: one step of the depth slider, drawn as the chain of agents it permits — the entry agent, then one
 * node per level that may be started, and a trailing run of dots where there is no limit.
 */
function DepthFigure({ levels, open = false }: { readonly levels: number; readonly open?: boolean }) {
  return (
    <span className="depth-figure" data-open={open ? 'true' : 'false'}>
      <span className="depth-figure__node depth-figure__node--entry" />
      {Array.from({ length: levels }, (_, level) => <span key={level} className="depth-figure__node" />)}
      {open ? <span className="depth-figure__more" /> : null}
    </span>
  );
}

/** PD-ORCH-019 clause 4: the slider's three steps, each saying what it permits. */
export const DEPTH_SLIDER_STEPS = [
  { label: '1 level', description: 'Only the main agent starts other agents. The agents it starts work alone.', figure: <DepthFigure levels={1} /> },
  { label: '2 levels', description: 'The main agent starts agents, and each of those may start agents of its own.', figure: <DepthFigure levels={2} /> },
  { label: 'No limit', description: 'Any agent may start agents, at any depth. The limits on how many agents exist and how many run at once still apply.', figure: <DepthFigure levels={3} open /> },
] as const;

function ClampedNumberField(props: { readonly id: string; readonly range: NumberRange; readonly shown: number; readonly onCommit: (value: number) => void; readonly description?: string }) {
  const { id, range, shown, onCommit } = props;
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <DesignInput id={id} className="input settings__number" type="number" min={range.min} max={range.max} step={1} data-clamped-number=""
      {...(props.description === undefined ? {} : { 'aria-description': props.description })}
      value={draft ?? shown}
      onInput={(e) => { const edit = clampedNumberEdit(e.currentTarget.value, range); if ('commit' in edit) { setDraft(null); onCommit(edit.commit); } else setDraft(edit.draft); }}
      onBlur={() => { if (draft === null) return; setDraft(null); onCommit(clampedNumberCommit(draft, range)); }} />
  );
}

/**
 * REQ-CONFIG-327's two confirmations, each Yes and Cancel with Cancel the default. Access beyond the workspace keeps the
 * requirement's words. The `autonomous` one says the three things PD-WORKSPACE-009 (OQ-468, ruled 2026-11-04) fixes in
 * place of REQ-CONFIG-327's residual guard, which the runtime never kept: REQ-TOOLS-044 has a file tool's outside path
 * refused by the fence and never asked about, and the terminal and MCP are not judged by path at all. Until 2026-11-05 the
 * body said the first of the three alone, an unrecorded departure from REQ-CONFIG-327
 * (`docs/archive/defects/the-autonomous-confirmation-dropped-the-residual-guard-clause-with-no-directive.md`).
 */
export const RUNTIME_CONFIRMATIONS = {
  outside: {
    title: 'Allow access beyond the workspace?',
    body: 'Agents will then be able to read and change files outside the chosen workspace. This belongs on only where a task genuinely needs it.',
  },
  autonomous: {
    title: 'Start runs in autonomous mode?',
    body: 'Mutating tools inside the workspace will be invoked without asking, except for the destructive commands the starter rules always deny. '
      + 'A file tool reaching a path outside the workspace is refused by the path fence and never asked about, unless access beyond the workspace is on. '
      + 'Terminal commands and MCP tools are not judged by the paths they reach; they are bounded only by OS confinement where it is active.',
  },
} as const;

/** PD-CONFIG-012 clause 5: where a runtime value comes from, read off the two files' own mappings. */
export function runtimeOriginOf(snapshot: ConfigSnapshot, key: string): ValueOrigin {
  return snapshot.rawRuntime.workspace !== null && key in snapshot.rawRuntime.workspace ? 'workspace' : snapshot.rawRuntime.global !== null && key in snapshot.rawRuntime.global ? 'global' : 'default';
}

/**
 * PD-CONFIG-012 clause 1 / PD-CONFIG-018 (R-155): the improvement loop and its analysis timeout — the two controls
 * Settings › Review owns, drawn here so the page and the Runtime category's policy card show one rendering of them
 * and never two that can drift. They write through the runtime save like every other row of that card.
 */
export function ImprovementRows(props: ConfigSettingsProps) {
  const { snapshot, pending, onChange } = props;
  if (!snapshot || !pending) return null;
  const rt = pending.runtime;
  // REQ-CONFIG-446 / REQ-CONFIG-419: what the timeout field states as stored is the saved configuration's value,
  // never the pending edit, which reaches the file only on Save.
  const stored = snapshot.runtime;
  return (<>
        <Toggle id="improvement" origin={runtimeOriginOf(snapshot, 'improvement_collector_enabled')} label="Improvement loop" hint="Runs one bounded background analysis after each completed task run and stores reviewable proposals in the Library." on={rt.improvement_collector_enabled} onChange={(v) => onChange({ kind: 'runtime', key: 'improvement_collector_enabled', value: v })} />
        {/* PD-CONFIG-003 revision 2 (OQ-223): the improvement analysis timeout, directly after the toggle it qualifies, in whole
            seconds clamped 10–600 over `runtime.improvement_collector_timeout`, drawn as the per-agent timeout is. A stored value
            outside the range is shown clamped and stated beneath, never rewritten until the field is changed (REQ-CONFIG-446,
            REQ-CONFIG-419). */}
        <div className="settings__action">
          <label htmlFor="improvement-timeout">Improvement analysis timeout</label>
          <ClampedNumberField id="improvement-timeout" range={IMPROVEMENT_TIMEOUT_SECONDS} description={storedSecondsDescription(stored.improvement_collector_timeout)} shown={improvementTimeoutForDisplay(rt.improvement_collector_timeout)} onCommit={(value) => onChange({ kind: 'runtime', key: 'improvement_collector_timeout', value })} /><span className="text-secondary">seconds</span>
          <Hint data-testid="improvement-timeout-hint">How long the background review of a finished run may take while the improvement loop is on; a review that runs longer ends with no proposals. It never holds up your work, and applies to runs started from now.</Hint>
          {storedImprovementTimeoutNote(stored.improvement_collector_timeout, rt.improvement_collector_timeout) !== null && <span className="text-secondary settings__hint" data-testid="improvement-timeout-stored">{storedImprovementTimeoutNote(stored.improvement_collector_timeout, rt.improvement_collector_timeout)}</span>}
        </div>
  </>);
}

/**
 * REQ-CONFIG-320..328 and 471, in the order the requirement fixes, and the Security policy card (`SecurityPolicy.tsx`,
 * ADR-0022/0023, Part AR; REQ-SANDBOX-113). (Until 2026-10-13 this said the card was not built for want of a confinement
 * backend; both have existed since Part AR.)
 */
export function RuntimeSettings(props: ConfigSettingsProps & { readonly part?: 'delegation' | 'runs' | 'permissions' }) {
  const { snapshot, pending, onChange, onSetField, part } = props;
  const [confirm, setConfirm] = useState<'outside' | 'autonomous' | null>(null);
  const [advancedScope, setAdvancedScope] = useState<'workspace' | 'global'>('workspace');
  const [advancedMessage, setAdvancedMessage] = useState<string | null>(null);
  if (!snapshot || !pending) return <p className="text-secondary">{props.loading ? 'Reading the configuration…' : props.error ?? 'No configuration service.'}</p>;
  if (!snapshot.loadOk) return <Fatal snapshot={snapshot} />;
  const rt = pending.runtime;
  // PD-CONFIG-012 clause 5: where a runtime value comes from, read off the two files' own mappings.
  const from = (key: string): ValueOrigin => runtimeOriginOf(snapshot, key);
  // REQ-CONFIG-446 / REQ-CONFIG-419: what the two timeout fields state as stored is the saved configuration's value, never the
  // pending edit, which reaches the file only on Save.
  const stored = snapshot.runtime;
  const raw = advancedScope === 'workspace' ? snapshot.rawRuntime.workspace : snapshot.rawRuntime.global;
  const writeDiagnostics = async (value: boolean) => {
    const r: Outcome = await onSetField(advancedScope, { runtime: { memory_diagnostics_enabled: value } });
    setAdvancedMessage(r.ok ? `memory_diagnostics_enabled is now ${value ? 'on' : 'off'} in the ${advancedScope} file.` : r.reason);
  };
  // The rows, each once. With no `part` they stand in REQ-CONFIG-320's order, as one category; PD-CONFIG-012 draws them on
  // three pages, and `part` names the page.
  const strategyRow = (<>
      <div className="settings__action">
        <label htmlFor="strategy">Delegation strategy</label>
        <DesignSelect id="strategy" className="input select settings__select" aria-label="Delegation strategy" value={pending.delegationStrategy} onChange={(e) => onChange({ kind: 'delegationStrategy', value: e.currentTarget.value as PendingSettings['delegationStrategy'] })}>
          {DELEGATION_STRATEGY_NAMES.map((s) => <option key={s} value={s}>{`${STRATEGY_LABELS[s]}: ${STRATEGY_HINTS[s]}`}</option>)}
        </DesignSelect>
        <Hint>How a run splits its work between agents. While no file states one, the money slider on the Runs page chooses it.</Hint>
      </div>
    </>);
  // PD-ORCH-021 clause 1: the money slider's default, first under Starting since it chooses the strategy below it (brief §10 Q11).
  const moneyRow = (<>
      <div className="settings__action" id="money-default" data-ui="money-default">
        <label htmlFor="money-default-slider">Money slider</label>
        <DesignStepSlider id="money-default-slider" aria-label="Money slider" className="settings__money" steps={MONEY_SLIDER_STEPS}
          value={moneyStopIndex(pending.moneySlider)} onChange={(index) => { const stop = MONEY_STOPS[index]; if (stop !== undefined) onChange({ kind: 'moneySlider', value: stop }); }} />
        <Origin of={snapshot.moneySlider.origin} /><Hint about="Money slider">{MONEY_SETTINGS_EXPLANATION}</Hint>
      </div>
    </>);
  const runStartRow = (<>
      <div className="settings__action">
        <label htmlFor="run-start-mode">Run-start mode</label>
        <DesignSelect id="run-start-mode" className="input select settings__select" aria-label="Run-start mode" aria-description="Decides whether a run produces a plan and waits for an answer before it changes anything." value={rt.run_start_mode} onChange={(e) => onChange({ kind: 'runtime', key: 'run_start_mode', value: e.currentTarget.value as 'auto' | 'plan' })}>
          {RUN_START_MODE_NAMES.map((m) => <option key={m} value={m}>{m}</option>)}
        </DesignSelect>
        <Hint data-testid="run-start-hint" data-released={props.planReleased === true ? 'true' : 'false'}>{runStartModeHint(props.planReleased === true)}</Hint>
      </div>
    </>);
  const depthRow = (<>
      <div className="settings__action">
        <label htmlFor="max-depth">Depth cap</label>
        {/* PD-ORCH-019 clause 4: three steps and no more; a file value of 3 or more is the no-limit step. */}
        <DesignStepSlider id="max-depth" aria-label="Depth cap" className="settings__depth" steps={DEPTH_SLIDER_STEPS}
          value={DEPTH_STEPS.findIndex((step) => step === Math.min(Math.max(rt.max_depth, DEPTH_STEPS[0]), UNLIMITED_DEPTH_FROM))}
          onChange={(index) => onChange({ kind: 'runtime', key: 'max_depth', value: DEPTH_STEPS[index] ?? UNLIMITED_DEPTH_FROM })} />
        <Origin of={from('max_depth')} />
      </div>
    </>);
  const fanOutRow = (<>
      {/* R-097 (the Settings brief's §8): one field to a row, so each control stands on the category's one axis; the order
          REQ-CONFIG-320 fixes is the DOM order it was. */}
      <div className="settings__action">
        <label htmlFor="max-active">Fan-out limit</label>
        <ClampedNumberField id="max-active" range={FAN_OUT_RANGE} shown={clampForDisplay(rt.max_active_children, FAN_OUT_RANGE.min, FAN_OUT_RANGE.max)} onCommit={(value) => onChange({ kind: 'runtime', key: 'max_active_children', value })} />
        <Origin of={from('max_active_children')} /><Hint about="Fan-out limit">How many agents one parent may have running at once.</Hint>
      </div>
    </>);
  const childTimeoutRow = (<>
      {/* PD-CONFIG-003 / REQ-MONITOR-286: the per-agent timeout, the third delegation limit, in whole minutes (1–240) over
          `runtime.child_timeout`'s seconds. A stored value it cannot show is shown clamped and stated beneath, never
          rewritten until the field is changed (REQ-CONFIG-446, REQ-CONFIG-419). */}
      <div className="settings__action">
        <label htmlFor="child-timeout">{PER_AGENT_TIMEOUT_LABEL}</label>
        <ClampedNumberField id="child-timeout" range={CHILD_TIMEOUT_MINUTES} description={storedSecondsDescription(stored.child_timeout)} shown={timeoutMinutesForDisplay(rt.child_timeout)} onCommit={(minutes) => onChange({ kind: 'runtime', key: 'child_timeout', value: timeoutSecondsFromInput(minutes) })} /><span className="text-secondary">minutes</span>
        <Hint data-testid="child-timeout-hint">Each delegated agent is stopped this long after it starts; the step in flight gets up to 30 s more, and an agent still making progress hands its work back to its parent. Applies to runs started from now.</Hint>
        {storedTimeoutNote(stored.child_timeout, rt.child_timeout) !== null && <span className="text-secondary settings__hint" data-testid="child-timeout-stored">{storedTimeoutNote(stored.child_timeout, rt.child_timeout)}</span>}
      </div>
    </>);
  const circuitBreakerRow = (<>
        <Toggle id="cb" label="Circuit breaker" hint="Watches each agent for repeated work and redirects it when it appears stuck." on={pending.circuitBreakerEnabled} onChange={(v) => onChange({ kind: 'circuitBreaker', value: v })} />
    </>);
  // PD-ORCH-018 clause 9: the supervisor's review settings, beside its switch and only while it is on; the two intervals
  // only in the mode that reads them.
  const review = pending.circuitBreakerReview;
  const reviewModels = ['small_model', ...snapshot.models.filter((m) => m !== 'small_model')];
  const reviewModelOptions = reviewModels.includes(review.model) ? reviewModels : [review.model, ...reviewModels];
  const REVIEW_MODE_LABEL = { on_signal: 'On a signal', periodic: 'At an interval' } as const;
  const ESCALATION_LABEL = { warn: 'Warn in chat and continue', pause: 'Pause the run', abort: 'End the run' } as const;
  const circuitBreakerReviewRows = !pending.circuitBreakerEnabled ? null : (<>
      <div className="settings__action">
        <label htmlFor="cb-review-mode">Progress review</label>
        <DesignSelect id="cb-review-mode" className="input select settings__select" aria-label="Progress review" value={review.review_mode} onChange={(e) => onChange({ kind: 'circuitBreakerReview', key: 'review_mode', value: e.currentTarget.value as typeof review.review_mode })}>
          {CIRCUIT_BREAKER_REVIEW_MODE_NAMES.map((m) => <option key={m} value={m}>{REVIEW_MODE_LABEL[m]}</option>)}
        </DesignSelect>
        <Hint about="Progress review">On a signal, an agent is reviewed once it repeats itself. At an interval, it is also reviewed every so many tool calls or messages, against its task; each review is one request to the review model.</Hint>
      </div>
      {review.review_mode === 'periodic' && (<>
        <div className="settings__action">
          <label htmlFor="cb-review-tools">Review every</label>
          <ClampedNumberField id="cb-review-tools" range={REVIEW_INTERVAL_RANGE} shown={clampForDisplay(review.review_interval_tool_calls, REVIEW_INTERVAL_RANGE.min, REVIEW_INTERVAL_RANGE.max)} onCommit={(value) => onChange({ kind: 'circuitBreakerReview', key: 'review_interval_tool_calls', value })} /><span className="text-secondary">tool calls</span>
        </div>
        <div className="settings__action">
          <label htmlFor="cb-review-messages">Or every</label>
          <ClampedNumberField id="cb-review-messages" range={REVIEW_INTERVAL_RANGE} shown={clampForDisplay(review.review_interval_messages, REVIEW_INTERVAL_RANGE.min, REVIEW_INTERVAL_RANGE.max)} onCommit={(value) => onChange({ kind: 'circuitBreakerReview', key: 'review_interval_messages', value })} /><span className="text-secondary">messages</span>
        </div>
      </>)}
      <div className="settings__action">
        <label htmlFor="cb-review-model">Review model</label>
        <DesignSelect id="cb-review-model" className="input select settings__select" aria-label="Review model" value={review.model} onChange={(e) => onChange({ kind: 'circuitBreakerReview', key: 'model', value: e.currentTarget.value })}>
          {reviewModelOptions.map((m) => <option key={m} value={m}>{m}</option>)}
        </DesignSelect>
        <Hint about="Review model">The model that judges whether an agent is circling. small_model follows the small slot.</Hint>
      </div>
      <div className="settings__action">
        <label htmlFor="cb-redirects">Redirect limit</label>
        <ClampedNumberField id="cb-redirects" range={REVIEW_INTERVAL_RANGE} shown={review.max_redirects} onCommit={(value) => onChange({ kind: 'circuitBreakerReview', key: 'max_redirects', value })} />
        <Hint about="Redirect limit">How many consecutive redirects each agent gets. Progress or a new instruction resets the count.</Hint>
      </div>
      <div className="settings__action">
        <label htmlFor="cb-escalation">After the redirect limit</label>
        <DesignSelect id="cb-escalation" className="input select settings__select" aria-label="After the redirect limit" value={review.escalation} onChange={(e) => onChange({ kind: 'circuitBreakerReview', key: 'escalation', value: e.currentTarget.value as typeof review.escalation })}>
          {CIRCUIT_BREAKER_ESCALATION_NAMES.map((m) => <option key={m} value={m}>{ESCALATION_LABEL[m]}</option>)}
        </DesignSelect>
        <Hint about="After the redirect limit">If the agent still needs a redirect, warn in chat and reset the count, pause for you to resume, or end the run as failed.</Hint>
      </div>
    </>);
  // PD-TOOLS-022 clause 8: the advisor's switch and, while it is on, the consults one agent may make in a run.
  const advisorRows = (<>
      <Toggle id="advisor" label="Advisor" hint="Lets an agent ask a stronger model for advice before it commits to an approach, when it is stuck, and before it finishes. The advisor reads the agent's conversation and answers; it runs no tools. Its model is the advisor_model slot on the Models page, which follows large_model until set." on={pending.advisor.enabled} onChange={(v) => onChange({ kind: 'advisor', key: 'enabled', value: v })} />
      {pending.advisor.enabled && (
        <div className="settings__action">
          <label htmlFor="advisor-uses">Advice per agent</label>
          <ClampedNumberField id="advisor-uses" range={ADVISOR_USES_RANGE} shown={clampForDisplay(pending.advisor.max_uses, ADVISOR_USES_RANGE.min, ADVISOR_USES_RANGE.max)} onCommit={(value) => onChange({ kind: 'advisor', key: 'max_uses', value })} /><span className="text-secondary">consults in a run</span>
          <Hint about="Advice per agent">Each consult is one request to the advisor's model with the agent's whole conversation, so it costs what that model charges for it. Applies to runs started from now.</Hint>
        </div>
      )}
    </>);
  const outsideRow = (<>
        <Toggle id="outside" origin={from('allow_outside_workspace')} label="Allow outside workspace" hint="Lets agents read and change files outside the chosen workspace." on={rt.allow_outside_workspace} onChange={(v) => { if (v) setConfirm('outside'); else onChange({ kind: 'runtime', key: 'allow_outside_workspace', value: false }); }} />
    </>);
  const keepGoingRow = (<>
        <Toggle id="keep-going" origin={from('keep_going')} label="Keep going" hint="A run holds itself open while the last verification suite still has a failing or timed-out check; no budget is extended." on={rt.keep_going} onChange={(v) => onChange({ kind: 'runtime', key: 'keep_going', value: v })} />
    </>);
  const permissionRow = (<>
        <div className="settings__action">
          <span>Permission mode</span>
          <div className="seg" role="radiogroup" aria-label="Permission mode, strictest first">
            {PERMISSION_PRESETS.map((m) => (
              <DesignButton key={m} type="button" role="radio" aria-checked={rt.permission_mode === m} className={`seg-opt${rt.permission_mode === m ? ' is-active' : ''}`} onClick={() => { if (m === 'autonomous') setConfirm('autonomous'); else onChange({ kind: 'runtime', key: 'permission_mode', value: m }); }}>{m}</DesignButton>
            ))}
          </div>
          <Hint>The preset a run starts from. Deferred to Save; it never reaches a live run — the composer's control does that.</Hint>
        </div>
    </>);
  const thresholdRow = (<>
        <div className="settings__action">
          <label htmlFor="threshold">Compression threshold</label>
          <ClampedNumberField id="threshold" range={COMPRESSION_THRESHOLD_RANGE} shown={clampForDisplay(pending.compressorThresholdPercentage, COMPRESSION_THRESHOLD_RANGE.min, COMPRESSION_THRESHOLD_RANGE.max)} onCommit={(value) => onChange({ kind: 'compressorThreshold', value })} /><span className="text-secondary">%</span>
          <Hint about="Compression threshold">Older conversation is summarised once an agent has filled this much of its model’s context.</Hint>
        </div>
    </>);
  const iterationRow = (<>
        <div className="settings__action">
          <label htmlFor="iterations">Iteration cap</label>
          <ClampedNumberField id="iterations" range={ITERATION_CAP_RANGE} shown={clampForDisplay(rt.max_iterations, ITERATION_CAP_RANGE.min, ITERATION_CAP_RANGE.max)} onCommit={(value) => onChange({ kind: 'runtime', key: 'max_iterations', value })} /><span className="text-secondary">iterations</span>
          <Hint about="Iteration cap">How many iterations a run may take before it stops.</Hint>
        </div>
    </>);
  const redactionRow = (<>
        <p className="text-tertiary settings__hint">Secret redaction is always active; there is no way to disable it from this screen.</p>
    </>);
  const securityPolicy = (<>
      <SecurityPolicy runtime={pending.runtime} onChange={onChange} confinement={props.confinement ?? null} onRecheck={props.onRecheckConfinement} dirty={props.dirty} />
    </>);
  const advancedCard = (<>
      <DesignCard className="card settings__card">
        <div className="settings__action">
          <label htmlFor="advanced-scope">Scope</label>
          <DesignSelect id="advanced-scope" className="input select settings__select" aria-label="Runtime scope" value={advancedScope} onChange={(e) => setAdvancedScope(e.currentTarget.value as 'workspace' | 'global')}>
            <option value="workspace">Workspace</option>
            <option value="global">Global</option>
          </DesignSelect>
          <Hint>The raw runtime mapping as the {advancedScope} file states it; a key absent here is stated elsewhere or inherited from the built-in defaults.</Hint>
        </div>
        <pre className="mono settings__raw" aria-label={`Raw runtime mapping of the ${advancedScope} file`}>{raw ? JSON.stringify(raw, null, 2) : '(no runtime: mapping in this file)'}</pre>
        <Toggle id="diagnostics" label="Memory diagnostics" hint="Written to the selected scope's file immediately and reloaded; outside Save and Discard — Discard does not undo it." on={snapshot.runtime.memory_diagnostics_enabled} disabled={!props.serviceAvailable} onChange={(v) => { void writeDiagnostics(v); }} />
        {advancedMessage && <div className="text-secondary settings__hint" role="status">{advancedMessage}</div>}
      </DesignCard>
    </>);
  const confirmations = (<>
      {confirm === 'outside' && <Confirm title={RUNTIME_CONFIRMATIONS.outside.title} body={RUNTIME_CONFIRMATIONS.outside.body} onCancel={() => setConfirm(null)} onYes={() => { setConfirm(null); onChange({ kind: 'runtime', key: 'allow_outside_workspace', value: true }); }} />}
      {confirm === 'autonomous' && <Confirm title={RUNTIME_CONFIRMATIONS.autonomous.title} body={RUNTIME_CONFIRMATIONS.autonomous.body} onCancel={() => setConfirm(null)} onYes={() => { setConfirm(null); onChange({ kind: 'runtime', key: 'permission_mode', value: 'autonomous' }); }} />}
    </>);
  if (part === 'delegation') return (
    <div className="settings__section">
      <SettingsTitle>Delegation</SettingsTitle>
      {/* PD-CONFIG-016 revision 2: the strategy and its limits first, then who may delegate; what governs any run,
          delegating or not, stands on Runs (PD-CONFIG-012 revision 3). */}
      {strategyRow}{depthRow}{fanOutRow}{childTimeoutRow}
      <DelegationRoster snapshot={snapshot} pending={pending} onChange={onChange} disabled={!props.serviceAvailable} />
    </div>
  );
  if (part === 'runs') return (
    <div className="settings__section">
      <SettingsTitle>Runs</SettingsTitle>
      <h2 className="settings__heading">Starting</h2>
      {moneyRow}{runStartRow}
      <h2 className="settings__heading">Limits</h2>
      {iterationRow}{thresholdRow}
      <h2 className="settings__heading">When an agent gets stuck</h2>
      {circuitBreakerRow}{circuitBreakerReviewRows}{advisorRows}
      <h2 className="settings__heading">Finishing</h2>
      {keepGoingRow}
      <h2 className="settings__heading">Advanced runtime</h2>
      {advancedCard}
    </div>
  );
  if (part === 'permissions') return (
    <div className="settings__section">
      <SettingsTitle>Permissions</SettingsTitle>
      <h2 className="settings__heading">Permission</h2>
      {permissionRow}{outsideRow}
      <div className="settings__action" data-testid="redaction-row">
        <span>Secret redaction</span>
        <span className="text-secondary">Always on</span>
        <Origin of="fixed" /><Hint about="Secret redaction">Secret redaction is always active; there is no way to disable it from this screen.</Hint>
      </div>
      <h2 className="settings__heading">Security policy</h2>
      {securityPolicy}
      {confirmations}
    </div>
  );
  return (
    <div className="settings__section">
      <SettingsTitle>{RUNTIME_CATEGORY_LABEL}</SettingsTitle>
      {strategyRow}{runStartRow}
      <h2 className="settings__heading">Delegation limits</h2>
      {depthRow}{fanOutRow}{childTimeoutRow}
      <h2 className="settings__heading">Runtime policy</h2>
      <DesignCard className="card settings__card">
        {circuitBreakerRow}{circuitBreakerReviewRows}{advisorRows}{outsideRow}<ImprovementRows {...props} />{keepGoingRow}{permissionRow}{thresholdRow}{iterationRow}{redactionRow}
      </DesignCard>
      <h2 className="settings__heading">Security policy</h2>
      {securityPolicy}
      <h2 className="settings__heading">Advanced runtime</h2>
      {advancedCard}
      {confirmations}
    </div>
  );
}

/** REQ-CONFIG-286: Save, Discard, Cancel in that order with Save as the default. */
/**
 * REQ-SHELL-073 / REQ-MONITOR-072 (Part R): the Interface category's "Agent pop-out" preference — off, an agent click
 * selects it in the inspector; on, it opens or raises the persona window. Written through the preference command at once
 * (ADR-0042), outside Save and Discard, like the theme and the motion setting beside it.
 */
export function AgentPopOutToggle({ on, onChange }: { on: boolean; onChange: (value: boolean) => void }) {
  return (
    <div className="settings__action" data-testid="agent-pop-out">
      <span id="agent-pop-out-label">Agent pop-out</span>
      <DesignButton type="button" className={`toggle${on ? ' is-on' : ''}`} role="switch" aria-labelledby="agent-pop-out-label" aria-checked={on} aria-description={`Agent pop-out is ${on ? 'enabled' : 'disabled'}.`} data-testid="agent-pop-out-toggle" onClick={() => onChange(!on)} />
      <Hint about="Agent pop-out">On, clicking an agent opens or raises its persona window; off, a click selects it in the inspector only. Explicit Pop out always opens the window.</Hint>
    </div>
  );
}

export function UnsavedGuardDialog({ onSave, onDiscard, onCancel }: { onSave: () => void; onDiscard: () => void; onCancel: () => void }) {
  return (
    <div className="dialog-backdrop" role="presentation">
      <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="unsaved-title">
        <h2 id="unsaved-title" className="dialog-title">Save settings before leaving?</h2>
        <p className="dialog-body">There are unsaved settings changes. Save them, discard them, or stay on this screen.</p>
        <div className="dialog-actions">
          <DesignButton type="button" className="btn btn-primary" autoFocus onClick={onSave}>Save</DesignButton>
          <DesignButton type="button" className="btn btn-secondary" onClick={onDiscard}>Discard</DesignButton>
          <DesignButton type="button" className="btn btn-ghost" onClick={onCancel}>Cancel</DesignButton>
        </div>
      </div>
    </div>
  );
}
