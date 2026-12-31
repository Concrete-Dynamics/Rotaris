import { t } from '@rotaris/i18n';
import { Msg, useWorded } from '../i18n.js';
import { useRef, useState, type ReactNode } from 'react';
import { Hint, Origin, SettingsTitle, type ValueOrigin } from './page.js';
import { CIRCUIT_BREAKER_ESCALATION_NAMES, CIRCUIT_BREAKER_REVIEW_MODE_NAMES, DELEGATION_STRATEGY_NAMES, DEPTH_STEPS, MONEY_STOPS, UNLIMITED_DEPTH_FROM, PERMISSION_PRESETS, RUN_START_MODE_NAMES, slotStandInOf, type ConfigSnapshot, type ConfinementVerdict, type EditableSlotName, type ModelSlotName, type ProviderRow, type RoleView, type ModeComparison, type DesktopSavePayload, contextSizeChoices, contextSizeLabel } from '@rotaris/contracts';
import { ORIGIN_WORDS } from '../design-system/origin.js';
import { authenticatePress, authenticateWords, ProvidersCard, providerStateTone, statesSignIn, type ProvidersCardProps } from './Providers.js';
import { providerOrder, SLOT_DETAILS, SLOT_LABELS, slotPurpose, slotRepair, tierPersonas, type SlotRepair } from './model-uses.js';
import { roleDisplayName } from './persona-names.js';
import { LEVEL_LABELS, personaGroups, personaModelPicker, personaOriginLine, personaPendingLines, personaReasoning } from './personas-table.js';
import { RunProfileDefaults, useProfileEditor, type ProfileDraft } from './ProfileEditor.js'; // PD-CONFIG-021
import { AS_CONFIGURED, asConfigured, fields, parseProfile, profilePersonaCells, underProfile, usesOfTargets, type TargetView } from './profile-view.js';
import { STRATEGY_HINTS, STRATEGY_LABELS } from '../strategy-labels.js';
import { ADVISOR_USES_RANGE, REVIEW_INTERVAL_RANGE, CHILD_TIMEOUT_MINUTES, clampedNumberCommit, clampedNumberEdit, clampForDisplay, COMPRESSION_THRESHOLD_RANGE, FAN_OUT_RANGE, ITERATION_CAP_RANGE, PER_AGENT_TIMEOUT_LABEL, RUNTIME_CATEGORY_LABEL, IMPROVEMENT_TIMEOUT_SECONDS, improvementTimeoutForDisplay, effectiveSlot, INTENT_CLASSIFIER, offeredForModel, pendingFrom, type EffectiveSlot, reasoningChoice, roleFieldChange, scopeCellOf, slotModelPick, leaveAsConfigured, leaveAsConfiguredLabel,type NumberRange, storedImprovementTimeoutNote, storedSecondsDescription, storedTimeoutNote, timeoutMinutesForDisplay, timeoutSecondsFromInput, type PendingChange, type PendingSettings } from './config-state.js';
import { SecurityPolicy } from './SecurityPolicy.js';
import { DelegationRoster } from './DelegationRoster.js'; // PD-CONFIG-016
import { DictationSettings } from './DictationSettings.js';
import { Button as DesignButton, Card as DesignCard, Input as DesignInput, SearchableSelect as DesignSearchableSelect, Select as DesignSelect, StepSlider as DesignStepSlider, Table as DesignTable } from '../design-system/index.js';
import { Confirm } from './Confirm.js';
import { UnsavedCue } from './UnsavedCue.js'; // PD-CONFIG-022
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

export type { ProfileDraft };
export interface ConfigSettingsProps {
  readonly profileDraft?: readonly [ProfileDraft | null, (draft: ProfileDraft | null) => void];
  readonly saveProfile?: (change: NonNullable<DesktopSavePayload['profileChange']>) => Promise<string | null>;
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
  const base = t('settings.configSettings.appliesFromTheNextRunWith');
  if (!planReleased) return base;
  return t('settings.configSettings.thisSessionIsReleasedAPlan', { base });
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
    <div ref={self} className="save-bar" role="group" aria-label={t('settings.configSettings.settingsSaveStatusAndActions')}>
      <span className={`save-bar__status${dirty ? ' is-dirty' : ''}`} role="status" aria-label={t('settings.configSettings.settingsSaveStatus')}>{dirty ? t('settings.configSettings.unsavedChanges') : t('settings.configSettings.allChangesSaved')}</span>
      {dirty && serviceAvailable && <DesignButton type="button" className="btn btn-primary btn-compact" disabled={saving} onClick={() => { void save(); }}>{saving ? t('common.saving') : t('common.save')}</DesignButton>}
      {dirty && <DesignButton type="button" className="btn btn-secondary btn-compact" onClick={() => { onDiscard(); focusPageHeading(self.current); }}>{t('settings.configSettings.discard')}</DesignButton>}
      {!serviceAvailable && dirty && <span className="text-secondary settings__hint">{t('settings.configSettings.settingsAreReadOnlyInThe')}</span>}
      {failure && <span className="composer__error" role="alert">{t('settings.configSettings.saveFailed', { failure })}{' '}<DesignButton type="button" className="btn btn-link" onClick={() => { void save(); }}>{t('settings.configSettings.retry')}</DesignButton></span>}
    </div>
  );
}


/**
 * REQ-CONFIG-478: the fatal load's report, drawn in place of a category's controls. Exported since 2026-10-14 for the Skills
 * category, whose policy is configuration too (OQ-279: the configuration is unloaded, not defaulted).
 */
export function Fatal({ snapshot }: { snapshot: ConfigSnapshot }) {
  return (
    <DesignCard className="card settings__fatal" role="alert">
      <div className="card-kicker">{t('settings.configSettings.configurationCouldNotBeLoaded')}</div>
      <p className="card-body">{snapshot.fatal}</p>
      <p className="card-meta"><Msg id="settings.configSettings.workspaceFileGlobalFile" values={{ code: <code className="mono">{snapshot.files.workspace}</code>, code2: <code className="mono">{snapshot.files.global}</code> }} /></p>
    </DesignCard>
  );
}

/** PD-CONFIG-020: the words a slot's origin line says, and after a removal what applies once Save has run. */
const SLOT_ORIGIN_WORDS = { get workspace() { return t('settings.configSettings.workspaceOverride'); }, get global() { return t('settings.configSettings.globalOverride'); }, get discovered() { return t('settings.configSettings.discovered'); }, get profile() { return t('settings.configSettings.setByThisProfile'); } } as const;
function afterSaveSuffix(after: EffectiveSlot): string {
  if (after.follows !== null) return t('settings.configSettings.inheritedFrom', { slotLabels: SLOT_LABELS[after.follows] });
  return after.origin === 'default' ? '' : ` (${SLOT_ORIGIN_WORDS[after.origin]})`;
}

/**
 * PD-CONFIG-020 clause 4: under a slot's model, the repair its provider row's health asks for — the row's own sign-in
 * action, or the picker where no provider serves the model.
 */
function SlotRepairLine({ slot, repair, onAuthenticate }: { readonly slot: EditableSlotName; readonly repair: SlotRepair; readonly onAuthenticate: (row: ProviderRow) => void }) {
  const state = repair.kind === 'no-provider' ? 'error' : repair.kind;
  const tone = providerStateTone(state);
  const words = repair.kind === 'no-provider' ? t('settings.configSettings.noProviderServesThisModel') : repair.kind === 'checking' ? t('common.checking') : repair.kind === 'error' ? t('settings.configSettings.error') : t('settings.configSettings.notAuthenticated');
  const act = repair.kind === 'unauthenticated' ? t('settings.configSettings.authenticate') : repair.kind === 'error' ? authenticateWords(repair.row).text : null;
  return (
    <div className="settings__slot-repair" data-repair={repair.kind} style={{ color: tone.word }}>
      <span className="provider-row__dot" aria-hidden="true" style={{ background: tone.dot }} />
      <span>{words}</span>
      {repair.kind === 'no-provider' && <DesignButton type="button" className="btn btn-link btn-compact" aria-label={t('settings.configSettings.chooseAModelFor', { slotLabels: SLOT_LABELS[slot] })} onClick={(e) => e.currentTarget.closest('td')?.querySelector<HTMLElement>('.settings__assignment-picker')?.focus()}>{t('settings.configSettings.chooseAModel')}</DesignButton>}
      {act !== null && repair.kind !== 'no-provider' && <DesignButton type="button" className="btn btn-link btn-compact" aria-label={t('settings.configSettings.for', { act, displayName: repair.row.displayName, slotLabels: SLOT_LABELS[slot] })} onClick={() => onAuthenticate(repair.row)}>{act}</DesignButton>}
    </div>
  );
}

const SLOT_GROUPS: readonly { readonly name: string; readonly slots: readonly EditableSlotName[] }[] = [
  { get name() { return t('settings.configSettings.personaTiers'); }, slots: ['large_model', 'medium_model', 'small_model'] },
  { get name() { return t('settings.configSettings.backgroundWork'); }, slots: ['fallback_model', 'default_summary_model', 'improvement_collector_model', 'retrospective_model', 'advisor_model'] },
];

/**
 * REQ-CONFIG-329..335, PD-CONFIG-020 and PD-CONFIG-002 revision 2: the providers the models use, then the eight slots by
 * their job in two groups — slot, model, reasoning strength; "Provider default" for unset; a stored `auto` under its own label.
 */
export function ModelsSettings(props: ConfigSettingsProps) {
  // PD-CONFIG-021 clause 3: with a profile as the target the page draws the configuration a run under it would read.
  const profile = useProfileEditor(props, t('settings.configSettings.theModelSlotsEditThisProfile'));
  const { snapshot, pending } = profile.view ?? props;
  const onChange = profile.editing ? profile.change : props.onChange;
  const slotsHeading = useRef<HTMLHeadingElement>(null);
  // PD-CONFIG-002 revision 2: the order is the configuration's as read — at mount, after Save, after a reload — never a pending edit's.
  const config = props.snapshot;
  const savedTarget = JSON.stringify([profile.editing, profile.name]);
  const used = useWorded(() => {
    if (config === null || !config.loadOk) return [];
    const saved = pendingFrom(config);
    const [editing, name] = JSON.parse(savedTarget) as [boolean, string | null];
    const entry = editing ? parseProfile(config.runProfiles?.entries.find((e) => e.name === name)?.portable ?? '') : null;
    return providerOrder(usesOfTargets(config, saved, editing ? { name, view: underProfile(config, saved, fields(entry?.['agents'])) } : null));
  }, [config, savedTarget]);
  const [keyRequest, setKeyRequest] = useState<{ readonly id: string; readonly seq: number } | null>(null);
  if (!snapshot || !pending) return <p className="text-secondary">{props.loading ? t('common.readingTheConfiguration') : props.error ?? t('common.noConfigurationService')}</p>;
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
      <SettingsTitle>{t('settings.configSettings.models')}</SettingsTitle>
      {profile.panel}
      {!profile.editing && <RunProfileDefaults {...props} />}
      {references.length > 0 && (
        <DesignCard className="card settings__referential" role="status">
          <div className="card-kicker">{t('settings.configSettings.unresolvedReferences')}</div>
          <ul className="card-body">{references.map((m) => <li key={m}>{m}</li>)}</ul>
        </DesignCard>
      )}
      {/*
        * PD-CONFIG-011 (R-105): the providers stand first. A slot can only name a model a provider serves, and the
        * notice that sends a user here ("No model provider is authenticated yet") is about the providers; under the
        * seven slot rows they began 470 px down the page at 1400x900 and below the fold at the minimum window.
        */}
      {providers === undefined
        ? <p className="text-secondary">{t('settings.configSettings.theProviderListIsNotAvailable')}</p>
        : <ProvidersCard {...providers} used={used} uses={usesOfTargets(props.snapshot ?? snapshot, props.pending ?? pending, profile.view === null ? null : { name: profile.name, view: profile.view })} onJumpToSlots={jumpToSlots} keyRequest={keyRequest} />}
      <h2 className="settings__heading" id="model-slots-heading" ref={slotsHeading} tabIndex={-1}>{t('settings.configSettings.modelSlots')}</h2>
      {!profile.invalid && <DesignTable className="table settings__grid settings__slots" aria-label={t('settings.configSettings.modelSlots')}>
        <colgroup><col className="settings__slot-column" /><col /><col className="settings__strength-column" /></colgroup>
        <thead><tr><th scope="col">{t('settings.configSettings.slot')}</th><th scope="col">{t('common.model')}</th><th scope="col">{t('settings.configSettings.reasoningStrength')}</th></tr></thead>
        {SLOT_GROUPS.map((group) => (
          <tbody key={group.name}>
            <tr className="settings__slot-group"><th scope="rowgroup" colSpan={3}>{group.name}</th></tr>
            {group.slots.map((slot) => {
              const view = slotOf(slot);
              // PD-CONFIG-021: a profile's picker holds what the profile states; what it leaves to the configuration is the first entry.
              const inherited = profile.view === null ? null : profile.without(slot);
              const value = inherited === null ? pending.slots[slot] ?? '' : view?.origin === 'profile' ? view.value ?? '' : '';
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
              const clearedNote = cleared === undefined ? null : t('settings.configSettings.theReasoningStrengthWasClearedBecause', { levelLabels: LEVEL_LABELS[cleared] ?? cleared });
              // PD-CONFIG-020 clause 2: a stand-in's change never clears a dependant's stored level (REQ-CONFIG-334); the row says so.
              const unoffered = after.follows !== null && after.model !== null && thinking != null && thinking !== '' && thinking !== 'auto' && !offered.includes(thinking)
                ? t('settings.configSettings.storedStrengthIsNotOfferedBy', { levelLabels: LEVEL_LABELS[thinking] ?? thinking, model: after.model }) : null;
              const description = [
                t('settings.configSettings.setsTheReasoningOrThinkingStrength', { slot }),
                ...(choice.editable ? [] : [t('settings.configSettings.sModelExposesNoConfigurableThinking', { slot })]),
                ...(clearedNote === null ? [] : [clearedNote]),
                ...(unoffered === null ? [] : [unoffered]),
              ].join(' ');
              const reasoningFollows = after.follows !== null && slotStandInOf(slot)?.reasoning === true;
              const removed = pending.removedSlots.includes(slot);
              const repair = slotRepair(after.model, snapshot, rows);
              const names = slot === 'large_model' || slot === 'medium_model' || slot === 'small_model' ? tierPersonas(snapshot, slot) : [];
              const detail = SLOT_DETAILS[slot];
              // PD-CONFIG-020 clause 2: closed on "Leave as configured", the picker shows the model alone, and the origin line
              // beneath says where it comes from.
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
                  <td data-field-state={view?.origin === 'workspace' || view?.origin === 'global' || view?.origin === 'profile' || shown !== (view?.value ?? null) ? 'explicit' : 'default'}>
                    <DesignSearchableSelect
                      className="input settings__assignment-picker"
                      ariaLabel={t('settings.configSettings.modelFor', { slot })}
                      nameWithValue
                      value={value}
                      options={[{ value: '', label: inherited === null ? leaveAsConfiguredLabel(slot, snapshot, pending) : t('settings.configSettings.asConfigured', { model: effectiveSlot(slot, inherited.snapshot, inherited.pending).model ?? t('common.noModel') }) }, ...options.map((m) => ({ value: m, label: m }))]}
                      closedLabel={value === '' && kept !== null ? kept : undefined}
                      onChange={(next) => {
                        if (inherited !== null) {
                          // PD-CONFIG-021: back to the configuration takes the slot out of the profile, and says nothing of its level.
                          if (next === '') { profile.inherit(slot); return; }
                          onChange(slotModelPick(slot, next, effectiveSlot(slot, inherited.snapshot, inherited.pending).model, value === '' ? null : value, offeredForModel(snapshot, next), thinking));
                          return;
                        }
                        // PD-CONFIG-020: "Leave as configured" goes back to what the file stores, a pending removal with it.
                        if (next === '') { onChange(leaveAsConfigured(slot, snapshot)); return; }
                        // REQ-CONFIG-334: the levels the NEWLY chosen model offers decide whether the stored strength is cleared.
                        const offeredNext = offeredForModel(snapshot, next);
                        onChange(slotModelPick(slot, next, view?.value ?? null, pending.slots[slot], offeredNext, thinking));
                      }}
                    />
                    {/* PD-CONFIG-020 clauses 2 and 3: under the picker, where the model comes from, or what applies after Save. */}
                    {removed ? (
                      <span className="settings__slot-origin is-pending" data-origin-line="model">
                        {t('settings.configSettings.workspaceOverrideRemovedWithItsReasoning', { withReasoning: String(pending.removableSlots[slot]?.withReasoning === true), model: after.model ?? t('common.noModel'), afterSaveSuffix: afterSaveSuffix(after) })}
                        <DesignButton type="button" className="btn btn-link btn-compact" aria-label={t('settings.configSettings.undoRemovingTheOverride', { slot })} onClick={(e) => { focusCellControl(e.currentTarget, '.settings__assignment-picker'); onChange({ kind: 'slotRemoval', slot, removed: false }); }}>{t('common.undo')}</DesignButton>
                      </span>
                    ) : after.follows !== null ? (
                      <span className="settings__slot-origin" data-origin-line="model">{t('settings.configSettings.inheritedFrom2', { slotLabels: SLOT_LABELS[after.follows] })}</span>
                    ) : after.origin === 'workspace' || after.origin === 'global' ? (
                      <span className="settings__slot-origin" data-origin-line="model" data-origin={after.origin}>
                        <i className={`ph ${ORIGIN_WORDS[after.origin].glyph}`} aria-hidden="true" />{SLOT_ORIGIN_WORDS[after.origin]}
                        {pending.removableSlots[slot] !== undefined && <DesignButton type="button" className="btn btn-ghost btn-compact" aria-label={t('settings.configSettings.removeOverride', { slot })} onClick={(e) => { focusCellControl(e.currentTarget, '.settings__assignment-picker'); onChange({ kind: 'slotRemoval', slot, removed: true }); }}>{t('settings.configSettings.removeOverride2')}</DesignButton>}
                      </span>
                    ) : after.origin === 'profile' ? (
                      <span className="settings__slot-origin" data-origin-line="model" data-origin="profile">
                        <i className={`ph ${ORIGIN_WORDS.profile.glyph}`} aria-hidden="true" />{SLOT_ORIGIN_WORDS.profile}
                        <DesignButton type="button" className="btn btn-ghost btn-compact" aria-label={t('settings.configSettings.removeFromProfile', { slot })} onClick={(e) => { focusCellControl(e.currentTarget, '.settings__assignment-picker'); profile.inherit(slot); }}>{t('settings.configSettings.removeFromProfile2')}</DesignButton>
                      </span>
                    ) : after.origin === 'discovered' ? <span className="settings__slot-origin" data-origin-line="model">{SLOT_ORIGIN_WORDS.discovered}</span> : null}
                    {repair !== null && <SlotRepairLine slot={slot} repair={repair} onAuthenticate={authenticate} />}
                  </td>
                  {reasoningFollows && after.follows !== null ? (
                    <td data-field-state="default">
                      <span className="settings__slot-level">{LEVEL_LABELS[after.thinking ?? 'provider_default'] ?? after.thinking}</span>
                      <span className="settings__slot-origin">{t('settings.configSettings.inheritedFrom2', { slotLabels: SLOT_LABELS[after.follows] })}</span>
                    </td>
                  ) : (
                    <td data-field-state={thinking == null || thinking === '' ? 'default' : 'explicit'}>
                      <DesignSelect className="input select settings__assignment-reasoning" aria-label={t('settings.configSettings.reasoningStrengthFor', { slot })} aria-description={description} value={profile.editing && profile.value(`${slot}_thinking`) === undefined ? AS_CONFIGURED : choice.selection} disabled={!choice.editable && !profile.editing} title={choice.editable || profile.editing ? undefined : t('settings.configSettings.thisModelExposesNoConfigurableThinking')} onChange={(e) => { if (e.currentTarget.value === AS_CONFIGURED) profile.inherit(`${slot}_thinking`); else onChange({ kind: 'slotThinking', slot, value: e.currentTarget.value === '' ? null : e.currentTarget.value }); }}>
                        {profile.editing && <option value={AS_CONFIGURED}>{asConfigured(props.pending?.slotThinking[slot] ?? null)}</option>}
                        <option value="">{t('settings.configSettings.providerDefault')}</option>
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
      </DesignTable>}
      <DictationSettings value={(props.pending ?? pending).dictation} onChange={props.onChange} credential={props.dictationCredential} />
    </div>
  );
}

/** Remove override and Undo leave the page with their line, so the focus goes to the cell's control they changed, never to the document. */
export function focusCellControl(from: Element, control: string): void {
  from.closest('td')?.querySelector<HTMLElement>(control)?.focus();
}

/** PD-CONFIG-011 revision 2 §2: under a persona's value, where it comes from with Remove override, then each pending change with Undo. */
function PersonaLines({ row, field, snapshot, pending, scope, onChange }: {
  readonly row: RoleView;
  readonly field: 'model' | 'thinking';
  readonly snapshot: ConfigSnapshot;
  readonly pending: PendingSettings;
  readonly scope: 'workspace' | 'global';
  readonly onChange: (change: PendingChange) => void;
}) {
  const origin = personaOriginLine(row, field, snapshot, pending, scope);
  const name = field === 'model' ? 'model' : 'reasoning';
  const act = (change: PendingChange | null) => { if (change !== null) onChange(change); };
  const refocus = (from: HTMLElement) => focusCellControl(from, field === 'model' ? '.settings__assignment-picker' : '.settings__assignment-reasoning');
  return (<>
    {origin !== null && (
      <span className="settings__slot-origin" data-origin-line={name}>
        <i className={`ph ${ORIGIN_WORDS[origin.origin].glyph}`} aria-hidden="true" />{origin.words}
        {origin.remove !== null && <DesignButton type="button" className="btn btn-ghost btn-compact" aria-label={origin.remove} onClick={(e) => { refocus(e.currentTarget); act(roleFieldChange(row, pending, scope, field, null)); }}>{t('settings.configSettings.removeOverride2')}</DesignButton>}
      </span>
    )}
    {personaPendingLines(row, field, pending, scope).map((line) => (
      <span key={line.scope} className="settings__slot-origin is-pending" data-pending-line={name} data-scope={line.scope}>
        {line.text}
        <DesignButton type="button" className="btn btn-link btn-compact" aria-label={line.undo} onClick={(e) => { refocus(e.currentTarget); onChange({ kind: 'role', role: row.role, scope: line.scope, undo: field }); }}>{t('common.undo')}</DesignButton>
      </span>
    ))}
  </>);
}

/** A persona's name, its identifier in the mono face, and the tool list the files state (PD-CONFIG-001's Tools cell). */
function PersonaName({ row }: { readonly row: RoleView }) {
  const name = roleDisplayName(row.role);
  return (
    <th scope="row" className="settings__assignment-name">
      {/* The identifier only where it says more than the name. */}
      <span className="settings__slot-name"><span className="settings__slot-label">{name}</span>{name !== row.role && <span className="mono settings__slot-key">{row.role}</span>}</span>
      {row.tools.length > 0 && <span className="settings__slot-what">{t('settings.configSettings.tools', { tools: row.tools.join(', ') })}</span>}
    </th>
  );
}

/** PD-CONFIG-021 clause 3: a persona with a run profile as the target — what the profile states, or the configured value and where that comes from. */
function ProfilePersonaRow({ row, configured, saved, profile, view }: { readonly row: RoleView; readonly configured: RoleView | undefined; readonly saved: RoleView | undefined; readonly profile: ReturnType<typeof useProfileEditor>; readonly view: TargetView }) {
  const { model, reasoning, moves } = profilePersonaCells(row, configured, saved, view);
  const line = (field: 'model' | 'thinking', origin: RoleView['modelOrigin']) => {
    const name = field === 'model' ? 'model' : 'reasoning';
    if (origin !== 'profile') return origin === 'default' ? null : <span className="settings__slot-origin" data-origin-line={name} data-origin={origin}>{origin !== 'discovered' && <i className={`ph ${ORIGIN_WORDS[origin].glyph}`} aria-hidden="true" />}{SLOT_ORIGIN_WORDS[origin]}</span>;
    return (
      <span className="settings__slot-origin" data-origin-line={name} data-origin="profile">
        <i className={`ph ${ORIGIN_WORDS.profile.glyph}`} aria-hidden="true" />{SLOT_ORIGIN_WORDS.profile}
        <DesignButton type="button" className="btn btn-ghost btn-compact" aria-label={t('settings.configSettings.removeFromProfileOf', { name, role: row.role })} onClick={(e) => { focusCellControl(e.currentTarget, field === 'model' ? '.settings__assignment-picker' : '.settings__assignment-reasoning'); profile.inherit(field, row.role); }}>{t('settings.configSettings.removeFromProfile2')}</DesignButton>
      </span>
    );
  };
  return (
    <tr data-persona={row.role}>
      <PersonaName row={row} />
      <td data-field-state={row.modelOrigin === 'default' ? 'default' : 'explicit'}>
        <DesignSearchableSelect className="input settings__assignment-picker" ariaLabel={t('settings.configSettings.modelFor2', { role: row.role })} value={model.value} options={model.options} closedLabel={model.closed} title={model.closed === undefined ? undefined : model.options[0]?.label}
          onChange={(next) => { if (next === '') profile.inherit('model', row.role); else profile.change({ kind: 'role', role: row.role, scope: 'workspace', model: next }); }}>
          <div className="searchable-select__foot">{model.foot}</div>
        </DesignSearchableSelect>
        {line('model', row.modelOrigin)}
        {moves !== null && <span className="settings__slot-origin is-pending" data-pending-line="model">{moves}</span>}
      </td>
      <td data-field-state={row.thinkingOrigin === 'default' ? 'default' : 'explicit'}>
        <DesignSelect className="input select settings__assignment-reasoning" aria-label={t('settings.configSettings.reasoningFor', { role: row.role })} value={reasoning.value} onChange={(e) => { if (e.currentTarget.value === AS_CONFIGURED) profile.inherit('thinking', row.role); else profile.change({ kind: 'role', role: row.role, scope: 'workspace', thinking: e.currentTarget.value }); }}>
          {reasoning.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </DesignSelect>
        {line('thinking', row.thinkingOrigin)}
      </td>
    </tr>
  );
}

/**
 * REQ-CONFIG-336..341 with PD-CONFIG-011 revision 2 §2: the edit-scope selector, then the personas grouped by what they follow,
 * each with its model and reasoning, the line saying where a value comes from and Remove override at the edit scope.
 * Intent Classifier states the slots it uses and draws no control (REQ-ORCH-009).
 */
export function PersonasSettings(props: ConfigSettingsProps & { readonly onOpenModels?: (() => void) | undefined }) {
  const profile = useProfileEditor(props, t('settings.configSettings.modelAndReasoningEditThisProfile'));
  const { snapshot, pending } = profile.view ?? props;
  const onChange = profile.editing ? profile.change : props.onChange;
  const [scope, setScope] = useState<'workspace' | 'global'>('workspace');
  const [query, setQuery] = useState('');
  const filterInput = useRef<HTMLInputElement>(null);
  if (!snapshot || !pending) return <p className="text-secondary">{props.loading ? t('common.readingTheConfiguration') : props.error ?? t('common.noConfigurationService')}</p>;
  if (!snapshot.loadOk) return <Fatal snapshot={snapshot} />;
  // PD-CONFIG-021: under a profile too the personas stand where the saved values put them, so no row moves under the pointer.
  // A persona only the draft's JSON defines stands beside them at once, under the tier its own model names.
  const savedSnapshot = profile.saved?.snapshot ?? snapshot;
  const draftOnly = profile.view === null ? [] : profile.view.snapshot.roles.filter((r) => !savedSnapshot.roles.some((known) => known.role === r.role));
  const grouped = draftOnly.length === 0 ? savedSnapshot : { ...savedSnapshot, roles: [...savedSnapshot.roles, ...draftOnly] };
  const { groups, status: filterStatus } = personaGroups(grouped, pending, query);
  const rowOf = (roles: readonly RoleView[] | undefined, role: string) => roles?.find((r) => r.role === role);
  const act = (change: PendingChange | null) => { if (change !== null) onChange(change); };
  return (
    <div className="settings__section">
      <SettingsTitle>{t('common.personas')}</SettingsTitle>
      {profile.panel}
      <div className="settings__persona-toolbar">
        <div className="settings__action settings__persona-scope">
          <label htmlFor="persona-scope">{t('common.editScope')}</label>
          <DesignSelect id="persona-scope" disabled={profile.editing} className="input select" aria-label={t('common.editScope')} aria-description={t('settings.configSettings.settlesWhetherEditsToARoles')} value={scope} onChange={(e) => setScope(e.currentTarget.value as 'workspace' | 'global')}>
            <option value="workspace">{t('common.workspace')}</option>
            <option value="global">{t('settings.configSettings.global')}</option>
          </DesignSelect>
          <Hint about={t('common.editScope')}>{t('settings.configSettings.switchingScopeCopiesNothingTheLine')}</Hint>
        </div>
        <div className="settings__persona-filter">
          <label htmlFor="persona-filter">{t('settings.configSettings.filterPersonas')}</label>
          <div className="settings__find settings__persona-filter-field">
            <i className="ph ph-magnifying-glass" aria-hidden="true" />
            <DesignInput id="persona-filter" ref={filterInput} className="input settings__find-input" type="search" placeholder={t('settings.configSettings.nameOrIdentifier')} autoComplete="off" spellCheck={false} aria-controls="persona-roles" value={query} onChange={(e) => setQuery(e.currentTarget.value)} />
            {query !== '' && <DesignButton type="button" className="btn btn-ghost btn-icon btn-compact settings__clear-find" aria-label={t('settings.configSettings.clearPersonaFilter')} title={t('settings.configSettings.clearPersonaFilter')} onClick={() => { setQuery(''); filterInput.current?.focus(); }}><i className="ph ph-x" aria-hidden="true" /></DesignButton>}
          </div>
        </div>
      </div>
      <div className="settings__persona-results text-secondary" role="status">{filterStatus}</div>
      {!profile.invalid && <DesignTable id="persona-roles" className="table settings__grid settings__roles" aria-label={t('common.personas')}>
        <colgroup><col className="settings__persona-column" /><col /><col className="settings__reasoning-column" /></colgroup>
        <thead><tr><th scope="col">{t('common.persona')}</th><th scope="col">{t('common.model')}</th><th scope="col">{t('common.reasoning')}</th></tr></thead>
        {groups.map((group) => (
          <tbody key={group.name}>
            <tr className="settings__slot-group">
              <th scope="rowgroup" colSpan={3}>{group.name}{group.model !== null && <span className="mono settings__group-model">{group.model}</span>}<span className="settings__group-count">{group.count}</span></th>
            </tr>
            {group.rows.map((r) => {
              if (r.role === INTENT_CLASSIFIER) return (
                <tr key={r.role} data-persona={r.role}>
                  <PersonaName row={r} />
                  <td data-field-state="default">
                    <span className="settings__slot-level">{t('settings.configSettings.smallThenFallbackThenSummaries')}</span>
                    {props.onOpenModels !== undefined && <span className="settings__slot-origin"><DesignButton type="button" className="btn btn-link btn-compact" aria-label={t('settings.configSettings.openTheModelSlotsOnModels')} onClick={props.onOpenModels}><Msg id="settings.configSettings.models2" values={{ i: <i className="ph ph-arrow-right" aria-hidden="true" /> }} /></DesignButton></span>}
                  </td>
                  <td data-field-state="default"><span className="settings__slot-level">{t('settings.configSettings.noLevelRequested')}</span></td>
                </tr>
              );
              if (profile.view !== null) {
                const row = rowOf(snapshot.roles, r.role) ?? r;
                return <ProfilePersonaRow key={r.role} row={row} configured={rowOf(profile.without('personas')?.snapshot.roles, r.role)} saved={rowOf(profile.saved?.snapshot.roles, r.role)} profile={profile} view={profile.view} />;
              }
              const picker = personaModelPicker(r, snapshot, pending, scope);
              const reasoning = personaReasoning(r, snapshot, pending, scope);
              const cell = scopeCellOf(r, pending, scope);
              return (
                <tr key={r.role} data-persona={r.role}>
                  <PersonaName row={r} />
                  <td data-field-state={cell.model.origin === 'default' && Object.keys(cell.model.pending).length === 0 ? 'default' : 'explicit'}>
                    <DesignSearchableSelect
                      className="input settings__assignment-picker"
                      ariaLabel={t('settings.configSettings.modelFor2', { role: r.role })}
                      value={picker.value}
                      options={picker.options}
                      closedLabel={picker.closed ?? undefined}
                      title={picker.closed !== null ? picker.options[0]?.label : undefined}
                      onChange={(next) => act(roleFieldChange(r, pending, scope, 'model', next !== '' ? next : picker.first === 'unset' ? null : undefined))}
                    >
                      {picker.foot !== null && <div className="searchable-select__foot">{picker.foot}</div>}
                    </DesignSearchableSelect>
                    <PersonaLines row={r} field="model" snapshot={snapshot} pending={pending} scope={scope} onChange={onChange} />
                  </td>
                  <td data-field-state={cell.reasoning.origin === 'default' && Object.keys(cell.reasoning.pending).length === 0 ? 'default' : 'explicit'}>
                    <DesignSelect className="input select settings__assignment-reasoning" aria-label={t('settings.configSettings.reasoningFor', { role: r.role })} value={reasoning.value} onChange={(e) => act(roleFieldChange(r, pending, scope, 'thinking', e.currentTarget.value === '' ? undefined : e.currentTarget.value))}>
                      {reasoning.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </DesignSelect>
                    <PersonaLines row={r} field="thinking" snapshot={snapshot} pending={pending} scope={scope} onChange={onChange} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        ))}
      </DesignTable>}
    </div>
  );
}

export function Toggle({ id, label, hint, on, onChange, disabled, testId, origin = 'default', cue }: { id: string; label: string; hint: string; on: boolean; onChange: (v: boolean) => void; disabled?: boolean; testId?: string; origin?: ValueOrigin; /** Beside the switch, when an unsaved change counts (`UnsavedCue`). */ cue?: ReactNode }) {
  return (
    <div className="settings__action">
      <span id={`${id}-label`}>{label}</span>
      {/* REQ-CONFIG-323: the accessible description states enabled or disabled and is regenerated on every change. */}
      <DesignButton type="button" className={`toggle${on ? ' is-on' : ''}`} role="switch" aria-labelledby={`${id}-label`} aria-description={t('settings.configSettings.isOnSelectTrueOther', { label, on: String(on) })} aria-checked={on} disabled={disabled} onClick={() => onChange(!on)} {...(testId ? { 'data-testid': testId, 'data-on': on ? 'true' : 'false' } : {})} />
      {cue}<Origin of={origin} /><Hint about={label}>{hint}</Hint>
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
  { get label() { return t('settings.configSettings.m1Level'); }, get description() { return t('settings.configSettings.onlyTheMainAgentStartsOther'); }, figure: <DepthFigure levels={1} /> },
  { get label() { return t('settings.configSettings.m2Levels'); }, get description() { return t('settings.configSettings.theMainAgentStartsAgentsAnd'); }, figure: <DepthFigure levels={2} /> },
  { get label() { return t('settings.configSettings.noLimit'); }, get description() { return t('settings.configSettings.anyAgentMayStartAgentsAt'); }, figure: <DepthFigure levels={3} open /> },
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
    get title() { return t('settings.configSettings.allowAccessBeyondTheWorkspace'); },
    get body() { return t('settings.configSettings.agentsWillThenBeAbleTo'); },
  },
  autonomous: {
    get title() { return t('settings.configSettings.startRunsInAutonomousMode'); },
    get body() { return t('settings.configSettings.mutatingToolsInsideTheWorkspaceWill'); },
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
        <Toggle id="improvement" origin={runtimeOriginOf(snapshot, 'improvement_collector_enabled')} label={t('settings.configSettings.improvementLoop')} hint={t('settings.configSettings.runsOneBoundedBackgroundAnalysisAfter')} on={rt.improvement_collector_enabled} onChange={(v) => onChange({ kind: 'runtime', key: 'improvement_collector_enabled', value: v })} />
        {/* PD-CONFIG-003 revision 2 (OQ-223): the improvement analysis timeout, directly after the toggle it qualifies, in whole
            seconds clamped 10–600 over `runtime.improvement_collector_timeout`, drawn as the per-agent timeout is. A stored value
            outside the range is shown clamped and stated beneath, never rewritten until the field is changed (REQ-CONFIG-446,
            REQ-CONFIG-419). */}
        <div className="settings__action">
          <label htmlFor="improvement-timeout">{t('settings.configSettings.improvementAnalysisTimeout')}</label>
          <ClampedNumberField id="improvement-timeout" range={IMPROVEMENT_TIMEOUT_SECONDS} description={storedSecondsDescription(stored.improvement_collector_timeout)} shown={improvementTimeoutForDisplay(rt.improvement_collector_timeout)} onCommit={(value) => onChange({ kind: 'runtime', key: 'improvement_collector_timeout', value })} /><span className="text-secondary">{t('settings.configSettings.seconds')}</span>
          <Hint data-testid="improvement-timeout-hint">{t('settings.configSettings.howLongTheBackgroundReviewOf')}</Hint>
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
  if (!snapshot || !pending) return <p className="text-secondary">{props.loading ? t('common.readingTheConfiguration') : props.error ?? t('common.noConfigurationService')}</p>;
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
    setAdvancedMessage(r.ok ? t('settings.configSettings.memoryDiagnosticsEnabledIsNowValue', { value: String(value), advancedScope }) : r.reason);
  };
  // The rows, each once. With no `part` they stand in REQ-CONFIG-320's order, as one category; PD-CONFIG-012 draws them on
  // three pages, and `part` names the page.
  const strategyRow = (<>
      <div className="settings__action">
        <label htmlFor="strategy">{t('settings.configSettings.delegationStrategy')}</label>
        <DesignSelect id="strategy" className="input select settings__select" aria-label={t('settings.configSettings.delegationStrategy')} value={pending.delegationStrategy} onChange={(e) => onChange({ kind: 'delegationStrategy', value: e.currentTarget.value as PendingSettings['delegationStrategy'] })}>
          {DELEGATION_STRATEGY_NAMES.map((s) => <option key={s} value={s}>{`${STRATEGY_LABELS[s]}: ${STRATEGY_HINTS[s]}`}</option>)}
        </DesignSelect>
        <Hint>{t('settings.configSettings.howARunSplitsItsWork')}</Hint>
      </div>
    </>);
  // PD-ORCH-021 clause 1: the money slider's default, first under Starting since it chooses the strategy below it (brief §10 Q11).
  const moneyRow = (<>
      <div className="settings__action" id="money-default" data-ui="money-default">
        <label htmlFor="money-default-slider">{t('settings.configSettings.moneySlider')}</label>
        <DesignStepSlider id="money-default-slider" aria-label={t('settings.configSettings.moneySlider')} className="settings__money" steps={MONEY_SLIDER_STEPS}
          value={moneyStopIndex(pending.moneySlider)} onChange={(index) => { const stop = MONEY_STOPS[index]; if (stop !== undefined) onChange({ kind: 'moneySlider', value: stop }); }} />
        <Origin of={snapshot.moneySlider.origin} /><Hint about={t('settings.configSettings.moneySlider')}>{MONEY_SETTINGS_EXPLANATION()}</Hint>
      </div>
    </>);
  const runStartRow = (<>
      <div className="settings__action">
        <label htmlFor="run-start-mode">{t('settings.configSettings.runStartMode')}</label>
        <DesignSelect id="run-start-mode" className="input select settings__select" aria-label={t('settings.configSettings.runStartMode')} aria-description={t('settings.configSettings.decidesWhetherARunProducesA')} value={rt.run_start_mode} onChange={(e) => onChange({ kind: 'runtime', key: 'run_start_mode', value: e.currentTarget.value as 'auto' | 'plan' })}>
          {RUN_START_MODE_NAMES.map((m) => <option key={m} value={m}>{m}</option>)}
        </DesignSelect>
        <UnsavedCue setting="run_start_mode" value={rt.run_start_mode} saved={snapshot.runtime.run_start_mode} />
        <Hint data-testid="run-start-hint" data-released={props.planReleased === true ? 'true' : 'false'}>{runStartModeHint(props.planReleased === true)}</Hint>
      </div>
    </>);
  const depthRow = (<>
      <div className="settings__action">
        <label htmlFor="max-depth">{t('settings.configSettings.depthCap')}</label>
        {/* PD-ORCH-019 clause 4: three steps and no more; a file value of 3 or more is the no-limit step. */}
        <DesignStepSlider id="max-depth" aria-label={t('settings.configSettings.depthCap')} className="settings__depth" steps={DEPTH_SLIDER_STEPS}
          value={DEPTH_STEPS.findIndex((step) => step === Math.min(Math.max(rt.max_depth, DEPTH_STEPS[0]), UNLIMITED_DEPTH_FROM))}
          onChange={(index) => onChange({ kind: 'runtime', key: 'max_depth', value: DEPTH_STEPS[index] ?? UNLIMITED_DEPTH_FROM })} />
        <Origin of={from('max_depth')} />
      </div>
    </>);
  const fanOutRow = (<>
      {/* R-097 (the Settings brief's §8): one field to a row, so each control stands on the category's one axis; the order
          REQ-CONFIG-320 fixes is the DOM order it was. */}
      <div className="settings__action">
        <label htmlFor="max-active">{t('settings.configSettings.fanOutLimit')}</label>
        <ClampedNumberField id="max-active" range={FAN_OUT_RANGE} shown={clampForDisplay(rt.max_active_children, FAN_OUT_RANGE.min, FAN_OUT_RANGE.max)} onCommit={(value) => onChange({ kind: 'runtime', key: 'max_active_children', value })} />
        <Origin of={from('max_active_children')} /><Hint about={t('settings.configSettings.fanOutLimit')}>{t('settings.configSettings.howManyAgentsOneParentMay')}</Hint>
      </div>
    </>);
  const childTimeoutRow = (<>
      {/* PD-CONFIG-003 / REQ-MONITOR-286: the per-agent timeout, the third delegation limit, in whole minutes (1–240) over
          `runtime.child_timeout`'s seconds. A stored value it cannot show is shown clamped and stated beneath, never
          rewritten until the field is changed (REQ-CONFIG-446, REQ-CONFIG-419). */}
      <div className="settings__action">
        <label htmlFor="child-timeout">{PER_AGENT_TIMEOUT_LABEL()}</label>
        <ClampedNumberField id="child-timeout" range={CHILD_TIMEOUT_MINUTES} description={storedSecondsDescription(stored.child_timeout)} shown={timeoutMinutesForDisplay(rt.child_timeout)} onCommit={(minutes) => onChange({ kind: 'runtime', key: 'child_timeout', value: timeoutSecondsFromInput(minutes) })} /><span className="text-secondary">{t('settings.configSettings.minutes')}</span>
        <Hint data-testid="child-timeout-hint">{t('settings.configSettings.eachDelegatedAgentIsStoppedThis')}</Hint>
        {storedTimeoutNote(stored.child_timeout, rt.child_timeout) !== null && <span className="text-secondary settings__hint" data-testid="child-timeout-stored">{storedTimeoutNote(stored.child_timeout, rt.child_timeout)}</span>}
      </div>
    </>);
  const circuitBreakerRow = (<>
        <Toggle id="cb" label={t('settings.configSettings.circuitBreaker')} hint={t('settings.configSettings.watchesEachAgentForRepeatedWork')} on={pending.circuitBreakerEnabled} onChange={(v) => onChange({ kind: 'circuitBreaker', value: v })} cue={<UnsavedCue setting="circuit_breaker" value={pending.circuitBreakerEnabled} saved={snapshot.circuitBreakerEnabled} />} />
    </>);
  // PD-ORCH-018 clause 9: the supervisor's review settings, beside its switch and only while it is on; the two intervals
  // only in the mode that reads them.
  const review = pending.circuitBreakerReview;
  const reviewModels = ['small_model', ...snapshot.models.filter((m) => m !== 'small_model')];
  const reviewModelOptions = reviewModels.includes(review.model) ? reviewModels : [review.model, ...reviewModels];
  const REVIEW_MODE_LABEL = { on_signal: t('settings.configSettings.onASignal'), periodic: t('settings.configSettings.atAnInterval') } as const;
  const ESCALATION_LABEL = { warn: t('settings.configSettings.warnInChatAndContinue'), pause: t('settings.configSettings.pauseTheRun'), abort: t('settings.configSettings.endTheRun') } as const;
  const circuitBreakerReviewRows = !pending.circuitBreakerEnabled ? null : (<>
      <div className="settings__action">
        <label htmlFor="cb-review-mode">{t('settings.configSettings.progressReview')}</label>
        <DesignSelect id="cb-review-mode" className="input select settings__select" aria-label={t('settings.configSettings.progressReview')} value={review.review_mode} onChange={(e) => onChange({ kind: 'circuitBreakerReview', key: 'review_mode', value: e.currentTarget.value as typeof review.review_mode })}>
          {CIRCUIT_BREAKER_REVIEW_MODE_NAMES.map((m) => <option key={m} value={m}>{REVIEW_MODE_LABEL[m]}</option>)}
        </DesignSelect>
        <Hint about={t('settings.configSettings.progressReview')}>{t('settings.configSettings.onASignalAnAgentIs')}</Hint>
      </div>
      {review.review_mode === 'periodic' && (<>
        <div className="settings__action">
          <label htmlFor="cb-review-tools">{t('settings.configSettings.reviewEvery')}</label>
          <ClampedNumberField id="cb-review-tools" range={REVIEW_INTERVAL_RANGE} shown={clampForDisplay(review.review_interval_tool_calls, REVIEW_INTERVAL_RANGE.min, REVIEW_INTERVAL_RANGE.max)} onCommit={(value) => onChange({ kind: 'circuitBreakerReview', key: 'review_interval_tool_calls', value })} /><span className="text-secondary">{t('settings.configSettings.toolCalls')}</span>
        </div>
        <div className="settings__action">
          <label htmlFor="cb-review-messages">{t('settings.configSettings.orEvery')}</label>
          <ClampedNumberField id="cb-review-messages" range={REVIEW_INTERVAL_RANGE} shown={clampForDisplay(review.review_interval_messages, REVIEW_INTERVAL_RANGE.min, REVIEW_INTERVAL_RANGE.max)} onCommit={(value) => onChange({ kind: 'circuitBreakerReview', key: 'review_interval_messages', value })} /><span className="text-secondary">{t('settings.configSettings.messages')}</span>
        </div>
      </>)}
      <div className="settings__action">
        <label htmlFor="cb-review-model">{t('settings.configSettings.reviewModel')}</label>
        <DesignSelect id="cb-review-model" className="input select settings__select" aria-label={t('settings.configSettings.reviewModel')} value={review.model} onChange={(e) => onChange({ kind: 'circuitBreakerReview', key: 'model', value: e.currentTarget.value })}>
          {reviewModelOptions.map((m) => <option key={m} value={m}>{m}</option>)}
        </DesignSelect>
        <Hint about={t('settings.configSettings.reviewModel')}>{t('settings.configSettings.theModelThatJudgesWhetherAn')}</Hint>
      </div>
      <div className="settings__action">
        <label htmlFor="cb-redirects">{t('settings.configSettings.redirectLimit')}</label>
        <ClampedNumberField id="cb-redirects" range={REVIEW_INTERVAL_RANGE} shown={review.max_redirects} onCommit={(value) => onChange({ kind: 'circuitBreakerReview', key: 'max_redirects', value })} />
        <Hint about={t('settings.configSettings.redirectLimit')}>{t('settings.configSettings.howManyConsecutiveRedirectsEachAgent')}</Hint>
      </div>
      <div className="settings__action">
        <label htmlFor="cb-escalation">{t('settings.configSettings.afterTheRedirectLimit')}</label>
        <DesignSelect id="cb-escalation" className="input select settings__select" aria-label={t('settings.configSettings.afterTheRedirectLimit')} value={review.escalation} onChange={(e) => onChange({ kind: 'circuitBreakerReview', key: 'escalation', value: e.currentTarget.value as typeof review.escalation })}>
          {CIRCUIT_BREAKER_ESCALATION_NAMES.map((m) => <option key={m} value={m}>{ESCALATION_LABEL[m]}</option>)}
        </DesignSelect>
        <Hint about={t('settings.configSettings.afterTheRedirectLimit')}>{t('settings.configSettings.ifTheAgentStillNeedsA')}</Hint>
      </div>
    </>);
  // PD-TOOLS-022 clause 8: the advisor's switch and, while it is on, the consults one agent may make in a run.
  const advisorRows = (<>
      <Toggle id="advisor" label={t('settings.configSettings.advisor')} hint={t('settings.configSettings.letsAnAgentAskAStronger')} on={pending.advisor.enabled} onChange={(v) => onChange({ kind: 'advisor', key: 'enabled', value: v })} />
      {pending.advisor.enabled && (
        <div className="settings__action">
          <label htmlFor="advisor-uses">{t('settings.configSettings.advicePerAgent')}</label>
          <ClampedNumberField id="advisor-uses" range={ADVISOR_USES_RANGE} shown={clampForDisplay(pending.advisor.max_uses, ADVISOR_USES_RANGE.min, ADVISOR_USES_RANGE.max)} onCommit={(value) => onChange({ kind: 'advisor', key: 'max_uses', value })} /><span className="text-secondary">{t('settings.configSettings.consultsInARun')}</span>
          <Hint about={t('settings.configSettings.advicePerAgent')}>{t('settings.configSettings.eachConsultIsOneRequestTo')}</Hint>
        </div>
      )}
    </>);
  const outsideRow = (<>
        <Toggle id="outside" origin={from('allow_outside_workspace')} label={t('common.allowOutsideWorkspace')} hint={t('settings.configSettings.letsAgentsReadAndChangeFiles')} on={rt.allow_outside_workspace} onChange={(v) => { if (v) setConfirm('outside'); else onChange({ kind: 'runtime', key: 'allow_outside_workspace', value: false }); }} cue={<UnsavedCue setting="allow_outside_workspace" value={rt.allow_outside_workspace} saved={snapshot.runtime.allow_outside_workspace} />} />
    </>);
  const keepGoingRow = (<>
        <Toggle id="keep-going" origin={from('keep_going')} label={t('settings.configSettings.keepGoing')} hint={t('settings.configSettings.aRunHoldsItselfOpenWhile')} on={rt.keep_going} onChange={(v) => onChange({ kind: 'runtime', key: 'keep_going', value: v })} />
    </>);
  const permissionRow = (<>
        <div className="settings__action">
          <span>{t('common.permissionMode')}</span>
          <div className="seg" role="radiogroup" aria-label={t('settings.configSettings.permissionModeStrictestFirst')}>
            {PERMISSION_PRESETS.map((m) => (
              <DesignButton key={m} type="button" role="radio" aria-checked={rt.permission_mode === m} className={`seg-opt${rt.permission_mode === m ? ' is-active' : ''}`} onClick={() => { if (m === 'autonomous') setConfirm('autonomous'); else onChange({ kind: 'runtime', key: 'permission_mode', value: m }); }}>{m}</DesignButton>
            ))}
          </div>
          <Hint>{t('settings.configSettings.thePresetARunStartsFrom')}</Hint>
        </div>
    </>);
  // PD-MONITOR-014 clause 1: the default for every project; a workspace that states its own is the one edited here, and the origin says so.
  const contextSizeRow = (<>
        <div className="settings__action">
          <label htmlFor="context-size">{t('settings.configSettings.contextSize')}</label>
          <DesignSelect id="context-size" className="input select settings__select" aria-label={t('settings.configSettings.contextSize')} value={String(pending.contextSize)} onChange={(e) => onChange({ kind: 'contextSize', value: Number(e.currentTarget.value) })}>
            {contextSizeChoices(null, pending.contextSize).map((size) => <option key={size} value={String(size)}>{t('settings.configSettings.contextSizeTokens', { size: contextSizeLabel(size) })}</option>)}
          </DesignSelect>
          {snapshot.contextSize && <Origin of={snapshot.contextSize.origin} />}
          <Hint about={t('settings.configSettings.contextSize')}>{t('settings.configSettings.howMuchOfAModelsContext')}</Hint>
        </div>
    </>);
  const thresholdRow = (<>
        <div className="settings__action">
          <label htmlFor="threshold">{t('settings.configSettings.compressionThreshold')}</label>
          <ClampedNumberField id="threshold" range={COMPRESSION_THRESHOLD_RANGE} shown={clampForDisplay(pending.compressorThresholdPercentage, COMPRESSION_THRESHOLD_RANGE.min, COMPRESSION_THRESHOLD_RANGE.max)} onCommit={(value) => onChange({ kind: 'compressorThreshold', value })} /><span className="text-secondary">%</span>
          <Hint about={t('settings.configSettings.compressionThreshold')}>{t('settings.configSettings.olderConversationIsSummarisedOnceAn')}</Hint>
        </div>
    </>);
  const iterationRow = (<>
        <div className="settings__action">
          <label htmlFor="iterations">{t('settings.configSettings.iterationCap')}</label>
          <ClampedNumberField id="iterations" range={ITERATION_CAP_RANGE} shown={clampForDisplay(rt.max_iterations, ITERATION_CAP_RANGE.min, ITERATION_CAP_RANGE.max)} onCommit={(value) => onChange({ kind: 'runtime', key: 'max_iterations', value })} /><span className="text-secondary">{t('settings.configSettings.iterations')}</span>
          <Hint about={t('settings.configSettings.iterationCap')}>{t('settings.configSettings.howManyIterationsARunMay')}</Hint>
        </div>
    </>);
  const redactionRow = (<>
        <p className="text-tertiary settings__hint">{t('settings.configSettings.secretRedactionIsAlwaysActiveThere')}</p>
    </>);
  const securityPolicy = (<>
      <SecurityPolicy runtime={pending.runtime} onChange={onChange} confinement={props.confinement ?? null} onRecheck={props.onRecheckConfinement} dirty={props.dirty} />
    </>);
  const advancedCard = (<>
      <DesignCard className="card settings__card">
        <div className="settings__action">
          <label htmlFor="advanced-scope">{t('settings.configSettings.scope')}</label>
          <DesignSelect id="advanced-scope" className="input select settings__select" aria-label={t('settings.configSettings.runtimeScope')} value={advancedScope} onChange={(e) => setAdvancedScope(e.currentTarget.value as 'workspace' | 'global')}>
            <option value="workspace">{t('common.workspace')}</option>
            <option value="global">{t('settings.configSettings.global')}</option>
          </DesignSelect>
          <Hint>{t('settings.configSettings.theRawRuntimeMappingAsThe', { advancedScope })}</Hint>
        </div>
        <pre className="mono settings__raw" aria-label={t('settings.configSettings.rawRuntimeMappingOfTheFile', { advancedScope })}>{raw ? JSON.stringify(raw, null, 2) : t('settings.configSettings.noRuntimeMappingInThisFile')}</pre>
        <Toggle id="diagnostics" label={t('settings.configSettings.memoryDiagnostics')} hint={t('settings.configSettings.writtenToTheSelectedScopesFile')} on={snapshot.runtime.memory_diagnostics_enabled} disabled={!props.serviceAvailable} onChange={(v) => { void writeDiagnostics(v); }} />
        {advancedMessage && <div className="text-secondary settings__hint" role="status">{advancedMessage}</div>}
      </DesignCard>
    </>);
  const confirmations = (<>
      {confirm === 'outside' && <Confirm title={RUNTIME_CONFIRMATIONS.outside.title} body={RUNTIME_CONFIRMATIONS.outside.body} onCancel={() => setConfirm(null)} onYes={() => { setConfirm(null); onChange({ kind: 'runtime', key: 'allow_outside_workspace', value: true }); }} />}
      {confirm === 'autonomous' && <Confirm title={RUNTIME_CONFIRMATIONS.autonomous.title} body={RUNTIME_CONFIRMATIONS.autonomous.body} onCancel={() => setConfirm(null)} onYes={() => { setConfirm(null); onChange({ kind: 'runtime', key: 'permission_mode', value: 'autonomous' }); }} />}
    </>);
  if (part === 'delegation') return (
    <div className="settings__section">
      <SettingsTitle>{t('settings.configSettings.delegation')}</SettingsTitle>
      {/* PD-CONFIG-016 revision 2: the strategy and its limits first, then who may delegate; what governs any run,
          delegating or not, stands on Runs (PD-CONFIG-012 revision 3). */}
      {strategyRow}{depthRow}{fanOutRow}{childTimeoutRow}
      <DelegationRoster snapshot={snapshot} pending={pending} onChange={onChange} disabled={!props.serviceAvailable} />
    </div>
  );
  if (part === 'runs') return (
    <div className="settings__section">
      <SettingsTitle>{t('settings.configSettings.runs')}</SettingsTitle>
      <h2 className="settings__heading">{t('settings.configSettings.starting')}</h2>
      {moneyRow}{runStartRow}
      <h2 className="settings__heading">{t('settings.configSettings.limits')}</h2>
      {iterationRow}{contextSizeRow}{thresholdRow}
      <h2 className="settings__heading">{t('settings.configSettings.whenAnAgentGetsStuck')}</h2>
      {circuitBreakerRow}{circuitBreakerReviewRows}{advisorRows}
      <h2 className="settings__heading">{t('settings.configSettings.finishing')}</h2>
      {keepGoingRow}
      <h2 className="settings__heading">{t('settings.configSettings.advancedRuntime')}</h2>
      {advancedCard}
    </div>
  );
  if (part === 'permissions') return (
    <div className="settings__section">
      <SettingsTitle>{t('settings.configSettings.permissions')}</SettingsTitle>
      <h2 className="settings__heading">{t('settings.configSettings.permission')}</h2>
      {permissionRow}{outsideRow}
      <div className="settings__action" data-testid="redaction-row">
        <span>{t('settings.configSettings.secretRedaction')}</span>
        <span className="text-secondary">{t('settings.configSettings.alwaysOn')}</span>
        <Origin of="fixed" /><Hint about={t('settings.configSettings.secretRedaction')}>{t('settings.configSettings.secretRedactionIsAlwaysActiveThere')}</Hint>
      </div>
      <h2 className="settings__heading">{t('settings.configSettings.securityPolicy')}</h2>
      {securityPolicy}
      {confirmations}
    </div>
  );
  return (
    <div className="settings__section">
      <SettingsTitle>{RUNTIME_CATEGORY_LABEL()}</SettingsTitle>
      {strategyRow}{runStartRow}
      <h2 className="settings__heading">{t('settings.configSettings.delegationLimits')}</h2>
      {depthRow}{fanOutRow}{childTimeoutRow}
      <h2 className="settings__heading">{t('settings.configSettings.runtimePolicy')}</h2>
      <DesignCard className="card settings__card">
        {circuitBreakerRow}{circuitBreakerReviewRows}{advisorRows}{outsideRow}<ImprovementRows {...props} />{keepGoingRow}{permissionRow}{contextSizeRow}{thresholdRow}{iterationRow}{redactionRow}
      </DesignCard>
      <h2 className="settings__heading">{t('settings.configSettings.securityPolicy')}</h2>
      {securityPolicy}
      <h2 className="settings__heading">{t('settings.configSettings.advancedRuntime')}</h2>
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
      <span id="agent-pop-out-label">{t('settings.configSettings.agentPopOut')}</span>
      <DesignButton type="button" className={`toggle${on ? ' is-on' : ''}`} role="switch" aria-labelledby="agent-pop-out-label" aria-checked={on} aria-description={t('settings.configSettings.agentPopOutIsOnSelect', { on: String(on) })} data-testid="agent-pop-out-toggle" onClick={() => onChange(!on)} />
      <Hint about={t('settings.configSettings.agentPopOut')}>{t('settings.configSettings.onClickingAnAgentOpensOr')}</Hint>
    </div>
  );
}

export function UnsavedGuardDialog({ onSave, onDiscard, onCancel }: { onSave: () => void; onDiscard: () => void; onCancel: () => void }) {
  return (
    <div className="dialog-backdrop" role="presentation">
      <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="unsaved-title">
        <h2 id="unsaved-title" className="dialog-title">{t('settings.configSettings.saveSettingsBeforeLeaving')}</h2>
        <p className="dialog-body">{t('settings.configSettings.thereAreUnsavedSettingsChangesSave')}</p>
        <div className="dialog-actions">
          <DesignButton type="button" className="btn btn-primary" autoFocus onClick={onSave}>{t('common.save')}</DesignButton>
          <DesignButton type="button" className="btn btn-secondary" onClick={onDiscard}>{t('settings.configSettings.discard')}</DesignButton>
          <DesignButton type="button" className="btn btn-ghost" onClick={onCancel}>{t('common.cancel')}</DesignButton>
        </div>
      </div>
    </div>
  );
}
