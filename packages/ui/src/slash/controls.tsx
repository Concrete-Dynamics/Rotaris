import { t } from '@rotaris/i18n';
import { useEffect, useRef, useState } from 'react';
import type { PromptsRootsResult, SkillsState } from '@rotaris/contracts';
import { ConfirmDialog } from '../ConfirmDialog.js';
import type { RunState } from '../composer.js';
import { NO_RUN_ACTIVE, TRANSCRIPT_EMPTY } from './catalogue.js';
import { bindChatControls, chatControls, CLEAR_DESCRIPTION, CLEAR_DIALOG_BODY, CLEAR_DIALOG_CONFIRM, CLEAR_DIALOG_IMPACT, CLEAR_DIALOG_TITLE, CLEAR_LABEL, compressNow, NOTHING_TO_COMPRESS_TOAST, TRANSCRIPT_ALREADY_EMPTY_TOAST, type ChatAcknowledger, type ControlAnswer } from './host.js';
import { cachedPromptRoots, readPromptRoots, registerPromptCommands } from './prompts.js';
import { cachedSkills, readSkills, registerSkillCommands, skillPathCommand, skillsListCommand } from './skills.js'; // ADR-0063
import type { Availability, SlashContext, SlashOutcome, SlashRegistry } from './types.js';
import { Button as DesignButton } from '../design-system/index.js';

/**
 * Part AO — the transcript toolbar's "Clear transcript" (REQ-CHAT-073/082/083/084), its dialog, the binding of the
 * chat-controls host (`host.ts` says why it is module-level), the re-registration of `/compress` and `/clear` over
 * the built-ins so both take this flow, and the prompt-file commands' registration (REQ-CHAT-160). Mounted in AN's
 * `slot:clear` in `WorkspaceView`, from whose closure every input below comes.
 */
export interface ClearTranscriptControlProps {
  readonly runState: RunState;
  readonly rowCount: number;
  /** The host's `slash.control`, as `WorkspaceView` was given it; absent means neither control can dispatch. */
  readonly control?: ((op: 'forceCompression' | 'clearTranscript') => Promise<{ ok: true; value?: string } | { ok: false; reason: string }>) | undefined;
  readonly onAcknowledge?: ChatAcknowledger | undefined;
  /** The catalogue's registry, so `/compress` and `/clear` route through this flow and the prompt files register. */
  readonly registry: SlashRegistry;
  /** REQ-CHAT-028/160: a value that changes on a configuration change — the roots are read again when it does. */
  readonly configKey: unknown;
  /**
   * REQ-CHAT-034 (ADR-0063): a counter the Settings Skills tab bumps after a rescan or a hand-loaded skill, so
   * the typeable commands list exactly the rescanned set. Undefined in a window that has no Settings surface,
   * which simply means the catalog is re-read on the other triggers alone.
   */
  readonly skillsRevision?: number | undefined;
  /** REQ-CHAT-162: `/skill <path>`'s loader, answered by the run host through main. Absent means the command is not offered. */
  readonly loadSkillFile?: ((path: string) => Promise<{ ok: true; name: string; marked?: boolean } | { ok: false; reason: string }>) | undefined;
  /** REQ-CHAT-162: `/skills`, the listing written as one saved system row by the run host. Absent means the command is not offered. */
  readonly listSkills?: (() => Promise<{ ok: true; count: number } | { ok: false; reason: string }>) | undefined;
  readonly onError?: ((reason: string) => void) | undefined;
}

/**
 * Drawn as the design draws the toolbar's other control (Part X's stash opener): a compact ghost text button on the
 * transcript toolbar's line, no container of its own — the mockup's transcript column header carries its actions as a
 * row of quiet controls after the run tag (`docs/design/README.md` §7), each an icon with a tooltip; the product draws
 * this row's controls as text since Part X's stash opener (the icon font exists — `ph ph-*` — and is not the reason), the
 * label is the specification's, and REQ-CHAT-082 fixes the accessible description.
 */
export function ClearTranscriptControl({ runState, rowCount, control, onAcknowledge, registry, configKey, skillsRevision, loadSkillFile, listSkills, onError }: ClearTranscriptControlProps) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const acknowledge: ChatAcknowledger = onAcknowledge ?? (() => undefined);
  const latest = useRef({ runState, rowCount, control, acknowledge });
  // The newest props, read by the host's getters and the deferred handlers; written after every render, never during one.
  useEffect(() => { latest.current = { runState, rowCount, control, acknowledge }; });
  const dispatch = async (op: 'forceCompression' | 'clearTranscript'): Promise<ControlAnswer> => {
    const c = latest.current.control;
    if (!c) return { ok: false, reason: t('slash.controls.opSelectTrueOtherIsNot', { op: String(op === 'forceCompression') }) };
    try { const r = await c(op); return r.ok ? { ok: true } : { ok: false, reason: r.reason }; }
    catch (cause) { return { ok: false, reason: cause instanceof Error ? cause.message : String(cause) }; }
  };
  const requestClear = () => {
    // REQ-CHAT-082: with an empty transcript the flow only toasts — reachable when the transcript emptied between
    // the moment the control was offered and the moment it was activated (REQ-CHAT-030's own note).
    if (latest.current.rowCount === 0) { latest.current.acknowledge('info', TRANSCRIPT_ALREADY_EMPTY_TOAST()); return; }
    setConfirming(true);
  };
  const confirmClear = async () => {
    setBusy(true);
    const r = await dispatch('clearTranscript');
    setBusy(false);
    setConfirming(false);
    // The run host raised the outcome — "Transcript cleared." or the failure notice — from the process that knows which;
    // a refusal here carries the renderer helper's own wording and goes to the composer's line, never invented here.
    if (!r.ok) onError?.(r.reason);
  };
  // The host: bound once; every read goes through `latest`, so the header and the palette see the current state.
  useEffect(() => {
    bindChatControls({
      get runState() { return latest.current.runState; },
      get rowCount() { return latest.current.rowCount; },
      noRunReason: NO_RUN_ACTIVE(),
      compress: () => dispatch('forceCompression'),
      requestClear,
      acknowledge: (kind, title, body) => latest.current.acknowledge(kind, title, body),
    });
    return () => bindChatControls(null);
  }, []);
  /**
   * REQ-CHAT-029/030/082 — `/compress` and `/clear` re-registered over the built-ins (REQ-CHAT-022: same name, same
   * place, replaced), so both take THIS flow: `/clear` opens REQ-CHAT-083's dialog rather than clearing outright, and
   * `/compress` toasts its start and reports a refusal with the reason. Their descriptions and gating are the
   * built-ins' (REQ-CHAT-029/030). Registered after the memo that built the registry, as Part AN's handoff foresaw.
   */
  useEffect(() => {
    const whileRunning = (ctx: SlashContext): Availability => (ctx.runState === 'running' ? { ok: true } : { ok: false, reason: NO_RUN_ACTIVE() });
    const whileRows = (ctx: SlashContext): Availability => (ctx.rowCount > 0 ? { ok: true } : { ok: false, reason: TRANSCRIPT_EMPTY() });
    registry.register({
      name: 'compress', description: t('slash.controls.compressAgentContext'), kind: 'action', availability: whileRunning,
      run: async (): Promise<SlashOutcome> => { const host = chatControls(); if (host === null) return { kind: 'failed', message: NOTHING_TO_COMPRESS_TOAST() }; const r = await compressNow(host); return r.ok ? { kind: 'executed' } : { kind: 'failed', message: r.reason }; },
    });
    registry.register({
      name: 'clear', description: t('slash.controls.clearTheTranscript'), kind: 'action', availability: whileRows,
      // REQ-CHAT-083: the dialog is the command's act; declining does nothing, which the outcome need not report.
      run: async (): Promise<SlashOutcome> => { chatControls()?.requestClear(); return { kind: 'executed' }; },
    });
  }, [registry]);
  /**
   * REQ-CHAT-160 / REQ-CHAT-028: the prompt files, read through the renderer's reader when the composer takes focus
   * and when the configuration changes (`configKey` is derived from the snapshot every `config:changed` repopulates),
   * and registered on the catalogue's registry after the built-ins so a taken name stays with its holder. A registry
   * rebuilt by its memo starts without them, so the last answer — kept beside the reader in `prompts.ts` — is re-applied
   * to the new registry at once. The popup's list is a memo of the text and the registry, so a registration that lands
   * after that list was built shows at the next keystroke, and the signal below says when one has landed.
   */
  const applied = useRef<{ registry: SlashRegistry | null; names: readonly string[] }>({ registry: null, names: [] });
  const [registered, setRegistered] = useState<readonly string[]>([]);
  const apply = (result: PromptsRootsResult) => {
    // Only the names THIS registrar put on THIS registry may be replaced; on a rebuilt registry every held name is somebody else's.
    const previous = applied.current.registry === registry ? new Set(applied.current.names) : new Set<string>();
    const r = registerPromptCommands(registry, result, previous);
    applied.current = { registry, names: r.names };
    setRegistered(r.names);
  };
  /**
   * Defect AO-2 (`chat-controls-proof`'s controls launch, red in one run of three): a read in flight when the registry was
   * rebuilt used to be applied through the closure that started it, so the answer landed on the registry the composer had
   * already replaced and the live one kept nothing until something else rebuilt it. The newest `apply` is held here and
   * every resolution calls that one.
   */
  const applyLatest = useRef(apply);
  useEffect(() => { applyLatest.current = apply; });
  const reload = () => {
    const p = readPromptRoots();
    if (p === null) return;
    void p.then((result) => applyLatest.current(result), () => undefined);
  };
  /**
   * Defect AO-1 (the proof's first launch): the catalogue's registry is rebuilt by its memo several times while the window
   * settles (the stash count, the reachable set and the command context each arrive once), and this effect READ THE DISK on
   * every rebuild — five root reads in the first 200 ms, each an IPC round trip and three directory listings. A rebuild
   * only needs the LAST answer re-applied to the new registry; the disk is read on focus, on a configuration change and
   * once when nothing is cached yet.
   */
  useEffect(() => { const cached = cachedPromptRoots(); if (cached !== null) apply(cached); else reload(); }, [registry]); // eslint-disable-line react-hooks/exhaustive-deps -- `apply`/`reload` close over refs.
  useEffect(() => { reload(); }, [configKey]);

  /*
   * ADR-0063 — the skill commands (REQ-CHAT-034, REQ-WORKSPACE-072), on exactly the prompt files' terms above and
   * for exactly their two reasons: a rebuilt registry re-applies the cached answer synchronously (AO-1, so a
   * rebuild costs no IPC), and a read in flight lands through the newest `apply` rather than the closure that
   * started it (AO-2, so a late answer reaches the LIVE registry).
   *
   * Re-read on a configuration change too, because `skills.enabled` and both override maps ARE configuration:
   * switching skills off in Settings must empty the popup without a restart (REQ-CONFIG-166).
   */
  const appliedSkills = useRef<{ registry: SlashRegistry | null; names: readonly string[] }>({ registry: null, names: [] });
  const [skillNames, setSkillNames] = useState<readonly string[]>([]);
  const applySkills = (state: SkillsState) => {
    const previous = appliedSkills.current.registry === registry ? new Set(appliedSkills.current.names) : new Set<string>();
    const r = registerSkillCommands(registry, state, previous);
    appliedSkills.current = { registry, names: r.names };
    setSkillNames(r.names);
  };
  const applySkillsLatest = useRef(applySkills);
  useEffect(() => { applySkillsLatest.current = applySkills; });
  const reloadSkills = () => {
    const p = readSkills();
    if (p === null) return;
    void p.then((state) => applySkillsLatest.current(state), () => undefined);
  };
  useEffect(() => { const cached = cachedSkills(); if (cached !== null) applySkills(cached); else reloadSkills(); }, [registry]); // eslint-disable-line react-hooks/exhaustive-deps -- `applySkills`/`reloadSkills` close over refs.
  useEffect(() => { reloadSkills(); }, [configKey]);
  /*
   * REQ-CHAT-034: "After a skill rescan, the catalogue MUST list exactly the rescanned set." The Settings tab
   * bumps this counter after a rescan or a hand-loaded skill (REQ-WORKSPACE-069, REQ-WORKSPACE-151); the composer
   * does not need to know which of the two happened, only that the catalog moved.
   */
  useEffect(() => { reloadSkills(); }, [skillsRevision]);
  /*
   * REQ-CHAT-162 — `/skill <path>`: loading a skill by hand from a typed path, on REQ-WORKSPACE-057's rules.
   * Registered separately from the generated per-skill commands because it is a fixed command rather than one
   * the catalog produces, and re-registering it on every rescan would be pointless churn. Its own `onLoaded`
   * re-reads the catalog, so the loaded skill's command appears without waiting for another trigger.
   */
  useEffect(() => {
    if (!loadSkillFile) return;
    registry.register(skillPathCommand(loadSkillFile, () => { reloadSkills(); }));
  }, [registry, loadSkillFile]);
  /*
   * REQ-CHAT-162 — `/skills`: the listing, written by the run host into the followed session as one saved system
   * row. Fixed, like `/skill`, and for the same reason registered on its own; a skill declaring the name `skills`
   * is offered `skills-2` whichever of the two registers first, and a prompt file `skills.md` keeps only
   * `/prompts:skills`, although it reaches this registry before this effect does (`FIXED_SKILL_COMMAND_NAMES`).
   */
  useEffect(() => {
    if (!listSkills) return;
    registry.register(skillsListCommand(listSkills));
  }, [registry, listSkills]);

  useEffect(() => {
    // The composer's `onFocus` is not this part's to add; the focus is observed as it bubbles.
    const onFocus = (e: FocusEvent) => { if (e.target instanceof HTMLElement && e.target.classList.contains('composer__input')) { reload(); reloadSkills(); } };
    document.addEventListener('focusin', onFocus);
    return () => document.removeEventListener('focusin', onFocus);
  }, []);
  const empty = rowCount === 0;
  return (
    <>
      <DesignButton type="button" className="btn btn-ghost btn-compact" data-testid="transcript-clear" aria-label={CLEAR_LABEL()}
        // REQ-CHAT-073: disabled on an empty transcript; REQ-CHAT-082: the accessible description, verbatim.
        disabled={empty || busy} aria-disabled={empty || busy} aria-describedby="transcript-clear-reason"
        title={empty ? TRANSCRIPT_EMPTY() : CLEAR_DESCRIPTION()} onClick={requestClear}><i className="ph ph-broom" aria-hidden="true" /><span className="tool-label">{CLEAR_LABEL()}</span></DesignButton>
      <span className="visually-hidden" id="transcript-clear-reason">{empty ? TRANSCRIPT_EMPTY() : CLEAR_DESCRIPTION()}</span>
      {/* Defect AO-2 — what this registrar has put on the registry the composer currently holds, and whether the roots have
        * been read at all. The popup's list is a memo of the text and that registry, so anything reading the popup must act
        * after a registration rather than at a fixed millisecond. Hidden: evidence, not a surface — it draws nothing and
        * reaches neither the accessibility tree nor the design. */}
      <span hidden data-testid="prompt-commands" data-count={registered.length} data-roots={cachedPromptRoots() === null ? 'unread' : 'read'} />
      {/* ADR-0063: the same evidence for the skill commands, for the same reason — a proof must act after a
        * registration rather than at a fixed millisecond. Hidden; it draws nothing and reaches no accessibility tree. */}
      <span hidden data-testid="skill-commands" data-count={skillNames.length} data-names={skillNames.join(',')} data-catalog={cachedSkills() === null ? 'unread' : 'read'} />
      {confirming && (
        <ConfirmDialog title={CLEAR_DIALOG_TITLE()} body={CLEAR_DIALOG_BODY()} lines={[CLEAR_DIALOG_IMPACT()]} confirmLabel={CLEAR_DIALOG_CONFIRM()} destructive busy={busy} testId="clear-transcript-dialog"
          onCancel={() => { if (!busy) setConfirming(false); }} onConfirm={() => { void confirmClear(); }} />
      )}
    </>
  );
}
