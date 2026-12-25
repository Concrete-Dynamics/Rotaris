import { t } from '@rotaris/i18n';
import { RUN_AGENT_ID, type CommandOutcome, type DelegationStrategyName, type CommandRequest, type ImageAttachmentInput, type MoneyStop, type PauseResolution, type PermissionPreset, type PlanDecision, type QuestionAnswers, type RendererBridge, type RunOverrides, type SessionRecord } from '@rotaris/contracts';
import { useShellState, type CancelOverlayStore } from '@rotaris/ui';
import type { NextStart } from './next-run.js'; // PD-CONFIG-021

/**
 * SESSION ACTIONS — the gestures a surface makes against the session this window is following.
 *
 * Every one of them was a free function in the renderer's composition root, closed over the module-scope bridge and
 * the module-scope replica, and every one repeats the same three moves: resolve focus to a session id, send one
 * command, and turn anything that is not a success into a sentence a surface can show. Eleven copies of that shape is
 * eleven chances to disagree about which of them wins — and they did disagree, for long enough that a refused
 * `/compress` reported the host's excuse instead of the engine's reason (the note inside `control` is the ruling).
 *
 * They are one module now, made once against two dependencies it is handed rather than two globals it reaches for.
 * That is the whole of the interface: a test hands it a plain object for each and exercises the refusal discipline
 * without a window, a preload or a main process, which is what nothing could do while they were closures.
 *
 * Every answer is `{ ok: true } | { ok: false, reason }` — never a throw, because the caller is a click handler, and
 * never a `CommandOutcome`, because a surface should not have to know the shape main answers in.
 */
export interface SessionActionDeps {
  /** One command in, one outcome out — the preload's, in a window; a recorder, in a test. */
  readonly bridge: Pick<RendererBridge, 'command'>;
  /**
   * Only the two facts these need of the replica: which session this window follows, and how to follow another. The
   * real one (ADR-0043) satisfies it and so does `{ getState: () => ({ sessionId, follow }) }`, which is the point.
   */
  readonly replica: {
    readonly getState: () => { readonly sessionId: string | null; readonly follow: (sessionId: string | null) => void; readonly session?: SessionRecord | null };
  };
  /**
   * REQ-MONITOR-127/128 / REQ-MONITOR-296: the overlay a confirmed cancel of one agent, or of the run, is shown through
   * before the engine answers (`cancel-overlay.ts`). The window's own; a test that does not exercise it hands none.
   */
  readonly cancels?: CancelOverlayStore;
  /** The instant an optimistic cancel stamps as its agents' end. */
  readonly now?: () => string;
}

export function createSessionActions({ bridge, replica, cancels, now = () => new Date().toISOString() }: SessionActionDeps) {
  /**
   * ADR-0019: `bridge.command` rejects when main's handler throws or the channel is gone
   * (`ipcRenderer.invoke`), and every answer of this module is never-throw — so a rejection is a
   * refusal carrying the cause, which the surface shows like any other (R0-2: the isolated start
   * met a rejection as a wedged, emptied, silent composer).
   */
  async function send(req: CommandRequest): Promise<CommandOutcome> {
    try { return await bridge.command(req); }
    catch (cause) { return { ok: false, code: 'command.unreachable', headline: t('renderer.sessionActions.theApplicationDidNotAnswer'), detail: cause instanceof Error ? cause.message : String(cause) }; }
  }
  /**
   * REQ-CHAT-011: no session → start one; a loaded session with no run → record the prompt.
   * PD-SHELL-019 clause 2: `/new worktree`'s choice, held in shell state, rides on the NEXT start and is consumed by it —
   * a refused start keeps it for the retry the composer offers. PD-CONFIG-021: `start` is the run profile and the choices over it
   * that the composer SHOWS (`useNextRun`), handed in rather than read again here, so what is sent is what was drawn; a
   * surface that shows none states none, and the configured default decides.
   */
  async function submitPrompt(text: string, attachments: readonly ImageAttachmentInput[], start: NextStart = {}): Promise<{ ok: true } | { ok: false; reason: string }> {
    const s = replica.getState();
    if (!s.sessionId) {
      const options = useShellState.getState().launchOptions;
      // PD-ORCH-021 clause 9: the stop the chip held before the session existed becomes the session's own.
      const moneyStop = useShellState.getState().pendingMoneyStop;
      const contextSize = useShellState.getState().pendingContextSize;
      // PD-ORCH-023 clause 3: the goal `/goal` held before the session existed becomes the session's own.
      const goal = useShellState.getState().pendingGoal;
      const r = await send({ kind: 'session.start', prompt: text, ...start, ...(moneyStop === null ? {} : { moneyStop }), ...(contextSize === null ? {} : { contextSize }), ...(goal === null ? {} : { goal }), ...(attachments.length === 0 ? {} : { attachments: [...attachments] }), ...(options === null ? {} : { isolation: options.isolation }) });
      if (!r.ok) return { ok: false, reason: r.detail ?? r.headline };
      // A refused start keeps the profile and the choices for the retry; a started session has taken both.
      useShellState.getState().setPendingProfile(undefined);
      useShellState.getState().dropPendingOverrides();
      useShellState.getState().takeLaunchOptions();
      useShellState.getState().takePendingMoneyStop();
      useShellState.getState().setPendingContextSize(null);
      useShellState.getState().takePendingGoal();
      const { sessionId } = r.value as { sessionId: string };
      replica.getState().follow(sessionId);
      // Every attach begins with a whole-session update (REQ-MONITOR-214); the transcript follows it.
      const sub = await send({ kind: 'session.subscribe', sessionId });
      if (!sub.ok) return { ok: false, reason: sub.detail ?? sub.headline };
      return { ok: true };
    }
    const r = await send({ kind: 'session.prompt', sessionId: s.sessionId, prompt: text, ...(attachments.length === 0 ? {} : { attachments: [...attachments] }) });
    return r.ok ? { ok: true } : { ok: false, reason: r.detail ?? r.headline };
  }

  /**
   * REQ-SESSION-186 / ADR-0013: the stop control — graceful, and forced on a second activation. The shell resolves focus
   * to a session id, then sends the control. PD-ORCH-005 clause 3: a stop brings the run to rest, and its unfinished
   * agents resume when the session is continued, so it is never the cancel below; forced or not, it is a stop
   * (PD-ORCH-005 clause 15).
   */
  async function stopRun(force: boolean): Promise<{ ok: true } | { ok: false; reason: string }> {
    const sessionId = replica.getState().sessionId;
    if (!sessionId) return { ok: false, reason: t('renderer.sessionActions.noRunIsActive') };
    const r = await send({ kind: 'session.control', request: { op: 'cancel', sessionId, args: { force } } });
    if (!r.ok) return { ok: false, reason: r.detail ?? r.headline };
    const result = r.value as { ok: boolean };
    return result.ok ? { ok: true } : { ok: false, reason: t('renderer.sessionActions.theRunIsNoLongerCancellable') };
  }

  /** REQ-TOOLS-077 / REQ-MONITOR-150: the mode change goes to the focused session; the run decides what actually happened. */
  async function setMode(mode: PermissionPreset): Promise<{ ok: true } | { ok: false; reason: string }> {
    // REQ-CONFIG-288 / ADR-0037 ESC-1: the composer's control writes ITS key through the scoped per-field path, nothing else; refused loudly when the file cannot be read (REQ-CONFIG-442).
    const written = await send({ kind: 'config.setField', patch: { runtime: { permission_mode: mode } } });
    if (!written.ok) return { ok: false, reason: written.detail ?? written.headline };
    const sessionId = replica.getState().sessionId;
    if (!sessionId) return { ok: true };
    const r = await send({ kind: 'session.control', request: { op: 'setPermissionMode', sessionId, args: { mode } } });
    if (!r.ok) return { ok: false, reason: r.detail ?? r.headline };
    return (r.value as { ok: boolean }).ok ? { ok: true } : { ok: false, reason: t('renderer.sessionActions.theRunDidNotAcceptThe') };
  }

  /**
   * REQ-MONITOR-126/127 and REQ-MONITOR-009: the confirmed cancel of the whole run, sent as the cancellation of the
   * reserved run id. PD-ORCH-005 clause 3 keeps it final — every agent ends `cancelled` and none is resumed — which is
   * what tells it apart from the stop above; every confirmed "Cancel the run?" sends it (clause 15). A refusal says the
   * run is no longer cancellable (REQ-MONITOR-127).
   *
   * REQ-MONITOR-127 / REQ-MONITOR-130 (acceptance A35): the session is shown `cancelling` from the moment the cancel is sent,
   * on every surface of this window — the Workspace, its inspector's meta line on the run-level agent, the Mission view's run
   * row and subtitle, a persona window's run instance (`agentStateLabel`, since the agent vocabulary has no `cancelling`) — through the overlay's run cancel
   * (`cancel-overlay.ts`), and its own status again on a refusal; an acceptance leaves it to the run's final read. Every confirmed "Cancel the run?" comes here, so no surface sets a state of its own for it.
   */
  async function cancelRun(): Promise<{ ok: true } | { ok: false; reason: string }> {
    const sessionId = replica.getState().sessionId;
    if (!sessionId) return { ok: false, reason: t('renderer.sessionActions.noRunIsActive') };
    const token = cancels?.getState().beginRun(replica.getState().session ?? null, now()) ?? null;
    const r = await send({ kind: 'session.control', request: { op: 'cancelAgent', sessionId, args: { agentId: RUN_AGENT_ID } } });
    const accepted = r.ok && (r.value as { ok: boolean }).ok;
    if (cancels && token !== null) {
      if (accepted) cancels.getState().accept(token, replica.getState().session ?? null);
      else cancels.getState().refuse(token);
    }
    if (!r.ok) return { ok: false, reason: r.detail ?? r.headline };
    return accepted ? { ok: true } : { ok: false, reason: t('renderer.sessionActions.theRunIsNoLongerCancellable') };
  }

  /**
   * REQ-MONITOR-009: cancel one child; the shell resolves the session, the run decides. A refusal carries the engine's
   * words when it states them — PD-ORCH-005 clause 16's at-rest cancel refused by the store's failure or another
   * process's lock, which say nothing of the agent — and otherwise says the agent is no longer cancellable (REQ-MONITOR-128).
   *
   * REQ-MONITOR-128 / REQ-MONITOR-296: the agent and each descendant cancelled with it are shown cancelled from the moment
   * the cancel is sent — every surface of this window reads the session through the overlay — and the prior state is
   * shown again on a refusal; an acceptance leaves the overlay to the next authoritative read. Every surface that cancels
   * one agent (the inspector, the Workspace's agents header, the Mission view, a persona window) comes here, the live
   * cancel and the at-rest cancel of a paused child (PD-ORCH-005 clause 16) alike.
   */
  async function cancelAgent(agentId: string): Promise<{ ok: true } | { ok: false; reason: string }> {
    const token = cancels?.getState().begin(replica.getState().session ?? null, agentId, now()) ?? null;
    const r = await control('cancelAgent', { agentId }, t('renderer.sessionActions.thatAgentIsNoLongerCancellable'));
    if (cancels && token !== null) {
      if (r.ok) cancels.getState().accept(token, replica.getState().session ?? null);
      else cancels.getState().refuse(token);
    }
    return r.ok ? { ok: true } : r;
  }

  /** ADR-0010 channel 1: one control against the focused session, `false` named as a refusal (REQ-MONITOR-006). */
  async function control(op: Parameters<typeof bridge.command>[0] extends infer R ? R extends { kind: 'session.control'; request: { op: infer O } } ? O : never : never, args: Record<string, string | number | boolean | null>, refusal: string): Promise<{ ok: true; value?: string } | { ok: false; reason: string }> {
    const sessionId = replica.getState().sessionId;
    if (!sessionId) return { ok: false, reason: t('renderer.sessionActions.noRunIsActive') };
    const r = await send({ kind: 'session.control', request: { op, sessionId, args } });
    if (!r.ok) return { ok: false, reason: r.detail ?? r.headline };
    // A refusal carries the ENGINE's words; the caller's sentence is only the fallback for a reply that states none.
    // `ControlResult` has carried `refusal` since Part AC and this helper discarded it, substituting the caller's string.
    // Harmless while the ops it names were unimplemented, and a lie the moment Part AO armed them: a `/compress` the
    // engine refused because no agent context was live reported that the host "does not support forceCompression yet".
    // Part AO saw this and raised it as a ruling request rather than widen a file it did not own (the note beside
    // `ControlRefusalSchema` in `contracts/src/control.ts`); the ruling, at merge 2, is to prefer the engine's message.
    const v = r.value as { ok: boolean; value?: string; refusal?: { code?: string; message?: string } };
    return v.ok ? { ok: true, ...(v.value === undefined ? {} : { value: v.value }) } : { ok: false, reason: v.refusal?.message ?? refusal };
  }

  /**
   * Part AC — REQ-CHAT-101/102: every step's answer in ONE control request. The answers map REQ-CHAT-095 fixes is a
   * record of records and `ControlRequestSchema`'s value space is not (REQ-MONITOR-013 limits arguments to text,
   * numbers, booleans and simple collections of those), so it crosses as two flat maps keyed by step id and is
   * recombined in `Sessions.control`. `delivered` is false unless a waiting call actually took the answers — which is
   * exactly what REQ-CHAT-102 turns into "the modal stays open", so it is never softened into an optimistic true.
   */
  async function answerQuestions(requestId: string, answers: QuestionAnswers): Promise<{ delivered: boolean }> {
    const sessionId = replica.getState().sessionId;
    if (!sessionId) return { delivered: false };
    const selected: Record<string, string | null> = {};
    const freeform: Record<string, string | null> = {};
    for (const [id, a] of Object.entries(answers)) { selected[id] = a.selected_option; freeform[id] = a.freeform_text; }
    const r = await send({ kind: 'session.control', request: { op: 'answerQuestion', sessionId, args: { requestId, selected, freeform } } });
    return { delivered: r.ok && (r.value as { ok: boolean }).ok };
  }

  /** REQ-CHAT-101: cancellation, forwarded to the waiting tool call, which the stepper emits exactly once. */
  function cancelQuestions(requestId: string): void {
    const sessionId = replica.getState().sessionId;
    if (!sessionId) return;
    void send({ kind: 'session.control', request: { op: 'cancelQuestions', sessionId, args: { requestId } } });
  }

  /**
   * REQ-SESSION-110 / REQ-MONITOR-125: continue the focused session, or resolve its pause. PD-ORCH-005 clause 6: the
   * agents a rest left paused resume, unless `withoutPaused` asks to continue without them — on a session a crash left
   * too (clause 18).
   */
  async function continueSession(action: PauseResolution = 'continue', opts: { readonly withoutPaused?: boolean } = {}): Promise<{ ok: true } | { ok: false; reason: string }> {
    const sessionId = replica.getState().sessionId;
    if (!sessionId) return { ok: false, reason: t('renderer.sessionActions.noSessionIsLoaded') };
    const r = await send({ kind: 'session.continue', sessionId, action, ...(opts.withoutPaused === true ? { withoutPaused: true } : {}) });
    return r.ok ? { ok: true } : { ok: false, reason: r.detail ?? r.headline };
  }

  /**
   * REQ-ORCH-154: the user's text over the plan awaiting a decision. It approves nothing — main forwards it to the
   * run host, which records it against the pending cycle and leaves the gate exactly where it was.
   */
  async function planEdit(text: string): Promise<{ ok: true } | { ok: false; reason: string }> {
    const sessionId = replica.getState().sessionId;
    if (!sessionId) return { ok: false, reason: t('renderer.sessionActions.noSessionIsLoaded') };
    const r = await send({ kind: 'session.planEdit', sessionId, text });
    return r.ok ? { ok: true } : { ok: false, reason: r.detail ?? r.headline };
  }

  /** REQ-ORCH-153: one of exactly three answers, with the changes `revise` hands to the next cycle. */
  async function planDecision(decision: PlanDecision, changes: string): Promise<{ ok: true } | { ok: false; reason: string }> {
    const sessionId = replica.getState().sessionId;
    if (!sessionId) return { ok: false, reason: t('renderer.sessionActions.noSessionIsLoaded') };
    const r = await send({ kind: 'session.planDecision', sessionId, decision, changes });
    return r.ok ? { ok: true } : { ok: false, reason: r.detail ?? r.headline };
  }

  /**
   * REQ-ORCH-152 / REQ-CONFIG-476 / ADR-0037 ESC-1: the run-start mode written through the scoped per-field path,
   * the same one the permission-mode chip uses. The composer's control and the start dialog's both come here, so
   * there is one key and no surface holds a mode of its own.
   *
   * PD-ORCH-003: choosing `plan` on a session an approval already released also RE-ARMS that session. The two are
   * one gesture because they are one intention — a user asking for `plan` on a released session is asking to be
   * shown the next plan, and writing only the key would leave the chip reading `Plan first` over a run that still
   * would not be held. The re-arm is sent second and its failure is reported: the mode is the durable half, and a
   * silent success over a gate that did not re-arm is the one outcome this directive exists to prevent. Choosing
   * `auto` re-arms nothing — it is the setting saying no gate is wanted at all.
   */
  async function setRunStartMode(mode: 'auto' | 'plan'): Promise<{ ok: true } | { ok: false; reason: string }> {
    const written = await send({ kind: 'config.setField', patch: { runtime: { run_start_mode: mode } } });
    if (!written.ok) return { ok: false, reason: written.detail ?? written.headline };
    if (mode !== 'plan') return { ok: true };
    const sessionId = replica.getState().sessionId;
    if (!sessionId) return { ok: true };
    const rearmed = await send({ kind: 'session.planRearm', sessionId });
    return rearmed.ok ? { ok: true } : { ok: false, reason: rearmed.detail ?? rearmed.headline };
  }

  /**
   * PD-ORCH-019 clause 10 (REQ-ORCH-025's "chosen where the run is started"): the composer's strategy for the next run. It
   * writes the one key Settings writes (`rotaris.delegation_strategy`) through the same save, so neither surface holds a
   * strategy of its own and the next run reads whichever was chosen last.
   */
  async function setDelegationStrategy(strategy: DelegationStrategyName): Promise<{ ok: true } | { ok: false; reason: string }> {
    const written = await send({ kind: 'config.save', save: { delegationStrategy: strategy } });
    return written.ok ? { ok: true } : { ok: false, reason: written.detail ?? written.headline };
  }

  /**
   * REQ-MONITOR-146 / REQ-MONITOR-194: the composer's "Model for the next run". The choice is the entry persona's model in the
   * configuration (`personas.<entry>.model`), written first; then — with a session followed — the engine is told it was an
   * explicit choice (`session.chooseNextModel`), which clears the pair's exclusion if the session holds it out of quota, as
   * every other model selector's choice does. A refusal of either is reported. Until 2026-10-02 (fin10) the configuration
   * write was all the chip did and the exclusion stood
   * (`docs/archive/defects/a-model-chosen-for-the-next-run-or-in-the-recovery-dialog-does-not-clear-an-exclusion.md`).
   */
  async function setNextModel(entryPersona: string, model: string): Promise<{ ok: true } | { ok: false; reason: string }> {
    const written = await send({ kind: 'config.setField', patch: { personas: { [entryPersona]: { model } } } });
    if (!written.ok) return { ok: false, reason: written.detail ?? written.headline };
    const sessionId = replica.getState().sessionId;
    return sessionId ? chosenByHand(sessionId, model) : { ok: true };
  }
  async function chosenByHand(sessionId: string, modelKey: string): Promise<{ ok: true } | { ok: false; reason: string }> {
    const chosen = await send({ kind: 'session.chooseNextModel', sessionId, modelKey });
    return chosen.ok ? { ok: true } : { ok: false, reason: chosen.detail ?? chosen.headline };
  }

  /**
   * PD-CONFIG-021 clause 1: a chip's choice, or `/model`'s, where the next run is under a run profile. It goes over the profile
   * for that run and into no configuration scope, where it would stand beneath the profile and change every other run instead.
   * With a session followed the run host holds it, beside the one profile that session has; with none it waits here for the
   * session the next prompt starts, under the name of the profile the composer showed when it was made.
   */
  async function overrideNextRun(choice: RunOverrides, profileName: string | null | undefined): Promise<{ ok: true } | { ok: false; reason: string }> {
    const sessionId = replica.getState().sessionId;
    if (!sessionId) {
      if (profileName == null) return { ok: false, reason: t('renderer.sessionActions.theNextSessionStartsOnStandard') };
      useShellState.getState().choosePendingOverride(profileName, choice);
      return { ok: true };
    }
    const r = await send({ kind: 'session.overrideNextRun', sessionId, runOverrides: choice });
    if (!r.ok) return { ok: false, reason: r.detail ?? r.headline };
    return choice.model === undefined ? { ok: true } : chosenByHand(sessionId, choice.model);
  }

  /**
   * REQ-NOTIFY-045 with REQ-NOTIFY-030 and REQ-NOTIFY-066 (OQ-178): a notice's retry. It resubmits the current composer
   * draft through `submitPrompt`, the composer's own path; or — the draft blank — asks the engine to resubmit the followed
   * session's last submitted prompt (`session.retry`), which it reads over every row, released ones included, and sends
   * with the images it carried, read back from the session's directory (REQ-CHAT-173). Either way it reaches the session
   * this window follows and never another's, and a refusal carries the engine's words. With no session followed there is
   * no failed run to retry, so nothing is started. Until 2026-10-02 the blank-draft branch searched this window's replica,
   * which holds the resident window only, and re-sent the text alone
   * (`docs/archive/defects/the-retry-action-reads-the-last-prompt-from-the-resident-window.md`,
   * `docs/archive/defects/the-retry-action-resubmits-a-prompt-without-its-images.md`).
   */
  async function retryRun(draft: string): Promise<{ ok: true; resubmitted: 'draft' | 'last-prompt' } | { ok: false; reason: string }> {
    const sessionId = replica.getState().sessionId;
    if (!sessionId) return { ok: false, reason: t('renderer.sessionActions.noSessionIsLoaded') };
    if (draft.trim() !== '') {
      const r = await submitPrompt(draft, []);
      return r.ok ? { ok: true, resubmitted: 'draft' } : r;
    }
    const r = await send({ kind: 'session.retry', sessionId });
    return r.ok ? { ok: true, resubmitted: 'last-prompt' } : { ok: false, reason: r.detail ?? r.headline };
  }

  /**
   * PD-ORCH-021 clauses 9 and 10: the composer chip's stop. With a session followed it is that session's own, written live or
   * at rest (`setMoneyStop`); with none it is held for the session the next prompt starts.
   */
  async function setMoneyStop(stop: MoneyStop): Promise<{ ok: true } | { ok: false; reason: string }> {
    const sessionId = replica.getState().sessionId;
    if (!sessionId) { useShellState.getState().setPendingMoneyStop(stop); return { ok: true }; }
    const r = await control('setMoneyStop', { stop }, t('renderer.sessionActions.theSessionDidNotTakeThat'));
    return r.ok ? { ok: true } : r;
  }

  /**
   * PD-MONITOR-014 clause 3: the context size chip's choice. With a session followed it is that session's own, written live or
   * at rest; with none it is held for the session the next prompt starts. Null follows the default.
   */
  async function setContextSize(size: number | null): Promise<{ ok: true } | { ok: false; reason: string }> {
    if (!replica.getState().sessionId) { useShellState.getState().setPendingContextSize(size); return { ok: true }; }
    const r = await control('setContextSize', { size }, t('renderer.sessionActions.theSessionDidNotTakeThatContextSize'));
    return r.ok ? { ok: true } : r;
  }

  /**
   * PD-ORCH-023 clauses 1 to 3: `/goal`'s write. With a session followed the goal is that session's own, written live or at
   * rest (`setGoal`); with none it is held for the session the next prompt starts. Null clears either.
   */
  async function setGoal(goal: string | null): Promise<{ ok: true } | { ok: false; reason: string }> {
    const sessionId = replica.getState().sessionId;
    if (!sessionId) { useShellState.getState().setPendingGoal(goal); return { ok: true }; }
    const r = await control('setGoal', { goal }, t('renderer.sessionActions.theSessionDidNotTakeThat2'));
    return r.ok ? { ok: true } : r;
  }

  return { answerQuestions, setContextSize, setGoal, setMoneyStop, cancelAgent, cancelQuestions, cancelRun, continueSession, control, overrideNextRun, planDecision, planEdit, retryRun, setDelegationStrategy, setMode, setNextModel, setRunStartMode, stopRun, submitPrompt };
}
