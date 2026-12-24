import { t } from '@rotaris/i18n';
import { millis, type Millis } from '@rotaris/kernel';
import type { CommandOutcome, ProcessReply, RunHostRequest, WorkspaceServiceRequest } from '@rotaris/contracts';
import type { StoreRefusal } from './store-notice.js';

/**
 * REQ-SESSION-201's restore and REQ-SESSION-202's deliberate new store, as main conducts them: every question before
 * anything is changed, Cancel the default everywhere, and the work in the workspace service (ADR-0002 c.7). Pure over its
 * dependencies, so a test drives every answer without an Electron process; `index.ts` hands it the dialogs, the service
 * link, the run host and the open.
 *
 * OQ-281 (ruled 2026-10-14 by the consortium under the owner's delegation, R-072): the refusal of a place that holds no store
 * stands, and Settings › Project › Session store is where the user resolves it. While `workspace.store-missing` is held for
 * the window's workspace:
 *  - the restore is admitted although the window has no workspace identifier (no store was handed to the run host), and the
 *    `runs.active` gate is skipped — there is no store a run could be recording into; the service's liveness gates still run
 *    inside the swap. The first dialog says what was found, and the success notice names where it was kept;
 *  - "Start a new session store" (`establishFlow`) is offered beside it: Cancel the default, the found place moved aside and
 *    kept, the dialog saying what was found and that it recovers nothing;
 *  - after either succeeds the window's open is completed (`reopen`), which clears the held refusal and withdraws its notice.
 * A window with no workspace at all is still `workspace.none`; a held `workspace.store-displaced` (OQ-266) stays as it was.
 *
 * OQ-477 (ruled 2026-11-04 by the consortium under R-072, no directive): a held `workspace.store-corrupt` — a store that failed
 * C1's integrity check — is resolved in the same place by the same two actions, each with a wording of its own:
 *  - the restore (REQ-SESSION-201) is admitted as under `store-missing`, its assessment asked with `heldCorrupt` so the
 *    target is checked and never opened; its first question, under PD-SESSION-005 (ruled on OQ-542) in place of the
 *    foreign-lock clause's count, says the store failed its check, quotes SQLite's report, says its sessions could not be
 *    counted and that whether it holds lock records naming another machine, and how many, cannot be read, what such records
 *    would mean, the clause's risk, and that the store is moved aside and kept unchanged while every session in it will no
 *    longer be listed;
 *  - "Set the damaged store aside and start a new one…" (`establishFlow`, ADR-0058 part 11's step 4) says what was found,
 *    that it recovers nothing and that this machine holds no other copy, and names the restore as the remedy that returns
 *    history (step 5) without looking for a backup. Cancel is the default and the cancel on both.
 */

export interface FlowWindow {
  readonly workspace: string;
  readonly workspaceId: string | undefined;
}

export interface BoxOptions {
  readonly type: 'question' | 'warning';
  readonly title: string;
  readonly message: string;
  readonly detail: string;
  readonly buttons: string[];
  readonly defaultId: number;
  readonly cancelId: number;
  readonly noLink: true;
}

export interface StoreFlowDeps<W extends FlowWindow> {
  readonly canonicalPath: (p: string) => string;
  /** The workspace service for a canonical root, or none running. */
  readonly service: (root: string) => { request(req: WorkspaceServiceRequest, ms: Millis): Promise<ProcessReply> } | undefined;
  readonly runHost: { request(req: RunHostRequest, ms: Millis): Promise<ProcessReply> };
  /** The refusal main holds for a canonical root (`storeRefusals`), if any. */
  readonly heldRefusal: (root: string) => StoreRefusal | undefined;
  readonly chooseArtifact: (w: W) => Promise<string | null>;
  readonly ask: (w: W, box: BoxOptions) => Promise<number>;
  readonly raiseNotice: (severity: 'info' | 'error', headline: string, detail?: string) => void;
  /** Complete (or redo) the window's open of `root` — `MainWindows.open`, which clears a held refusal on success. */
  readonly reopen: (root: string, w: W) => Promise<unknown>;
}

const cancelled = (): CommandOutcome => ({ ok: true, value: { cancelled: true } });

function refusal(r: ProcessReply, headline: string): CommandOutcome {
  const detail = r.kind === 'refused' ? [r.headline, r.detail].filter(Boolean).join(': ') : `unexpected reply ${r.kind}`;
  return { ok: false, code: r.kind === 'refused' ? r.code : 'reply.unexpected', headline, detail };
}

/** Which held store refusal Settings › Project resolves: a place holding no store (OQ-281) or a store that failed its check (OQ-477). */
export type HeldStore = 'missing' | 'corrupt';

/** The window's workspace root, and which refusal its open is held under that these flows resolve, if any (OQ-281, OQ-477). */
function placeOf<W extends FlowWindow>(w: W, deps: StoreFlowDeps<W>): { readonly root: string | null; readonly held: HeldStore | null } {
  if (w.workspace === '(no workspace)' || w.workspace === '') return { root: null, held: null };
  const root = deps.canonicalPath(w.workspace);
  if (w.workspaceId !== undefined) return { root, held: null };
  const code = deps.heldRefusal(root)?.code;
  return { root, held: code === 'workspace.store-missing' ? 'missing' : code === 'workspace.store-corrupt' ? 'corrupt' : null };
}

/**
 * PD-SESSION-005 (ruled on OQ-542; OQ-477): the first question's account of a target that failed its integrity check, in place
 * of the count REQ-SESSION-201's foreign-lock clause asks for — the report quoted; that how many sessions it holds cannot be
 * read, nor whether it holds lock records naming another machine, or how many; what such records would mean, that nothing on
 * this machine writes under them because no store was handed to the run host under the held refusal; the clause's risk
 * unchanged; and what becomes of its sessions. It is the one confirmation of that condition: Cancel the default, and no
 * second question asked for it.
 */
export function unreadableTargetText(report: readonly string[], backupSessions: number): string {
  return t('main.storeResolution.theSessionStoreThisBackupRestores', { report: report.join('; '), backupSessions });
}

export async function restoreFlow<W extends FlowWindow>(w: W, deps: StoreFlowDeps<W>): Promise<CommandOutcome> {
  const { root, held } = placeOf(w, deps);
  if (root === null || (!w.workspaceId && held === null)) return { ok: false, code: 'workspace.none', headline: t('main.storeResolution.openAWorkspaceBeforeRestoringIts') };
  const svc = deps.service(root);
  if (!svc) return { ok: false, code: 'workspace.none', headline: t('main.requirementsRuns.theWorkspaceServiceIsNotRunning') };
  // REQ-SESSION-201 / REQ-SHELL-021's gate: refused while a run is active; the service's liveness gates hold it for the whole
  // restore. Under a held refusal no store was handed to the run host, so no run can be recording into one (OQ-281, OQ-477).
  if (held === null && w.workspaceId) {
    const active = await deps.runHost.request({ kind: 'runs.active', workspaceId: w.workspaceId }, millis(5_000));
    if (active.kind === 'runs.count' && active.count > 0) return { ok: false, code: 'run.active', headline: t('main.storeResolution.finishTheActiveRunBeforeRestoring') };
  }
  const artifact = await deps.chooseArtifact(w);
  if (!artifact) return cancelled();
  const assessed = await svc.request({ kind: 'workspace.restore.assess', workspaceRoot: root, artifact, ...(held === 'corrupt' ? { heldCorrupt: true } : {}) }, millis(120_000));
  if (assessed.kind !== 'workspace.restore.assessment') return refusal(assessed, t('main.storeResolution.theBackupCouldNotBeAssessed'));
  const a = assessed.assessment;
  if (a.refusal) { deps.raiseNotice('error', t('main.storeResolution.theRestoreWasRefused'), a.refusal.detail); return { ok: false, code: `restore.${a.refusal.why}`, headline: t('main.storeResolution.theRestoreWasRefused'), detail: a.refusal.detail }; }

  // 1 — which workspace, when, and what it does to the store that is there now. Cancel is the default.
  const from = a.artifact.lastSeenWorkspacePath ?? a.artifact.workspaceId;
  const unreadable = a.target.unreadable;
  const nowText = unreadable
    ? unreadableTargetText(unreadable.report, a.artifact.sessions)
    : a.target.exists
    ? t('main.storeResolution.theStoreThisBackupRestoresInto', { sessions: a.target.sessions, sessions2: a.artifact.sessions })
    : a.target.placeEmpty
      // OQ-281: REQ-SESSION-202's condition, said as what was found; what is in the place is kept, never deleted.
      ? t('main.storeResolution.thePlaceForThisWorkspacesSession2', { sessions: a.artifact.sessions })
      : t('main.storeResolution.noStoreExistsHereForThis', { sessions: a.artifact.sessions });
  const first = await deps.ask(w, {
    type: 'question', title: t('main.storeResolution.restoreTheSessionStore'), message: t('main.storeResolution.thisBackupWasTakenFromOn', { from, takenAtUtc: a.artifact.takenAtUtc }), detail: nowText,
    buttons: [t('main.storeResolution.cancel'), t('main.storeResolution.restore')], defaultId: 0, cancelId: 0, noLink: true,
  });
  if (first !== 1) return cancelled();

  // 2 — the identifier (ADR-0058 case (c), ESC-26): both values named, the consequence stated, cancel the default.
  let identifier: 'workspace' | 'artifact-store' | 'establish' = a.identifier.case === 'same' ? 'workspace' : 'establish';
  if (a.identifier.case === 'different') {
    const mine = a.identifier.current ?? '';
    const theirs = a.artifact.workspaceId;
    const second = await deps.ask(w, {
      type: 'warning', title: t('main.storeResolution.thisWorkspaceCarriesADifferentIdentifier'),
      message: t('main.storeResolution.thisWorkspacesIdentifierIsTheBackup', { mine, theirs }),
      detail: t('main.storeResolution.restoreIntoTheBackupsOwnStore', { theirs, mine }),
      buttons: [t('main.storeResolution.cancel'), t('main.storeResolution.restoreIntoTheBackupsOwnStore2'), t('main.storeResolution.replaceTheIdentifierAndRestore')], defaultId: 0, cancelId: 0, noLink: true,
    });
    if (second === 0) return cancelled();
    identifier = second === 1 ? 'artifact-store' : 'establish';
  }

  // 3 — D9 / IC-4: lock rows naming another machine, together, with the risk stated. Cancel is the default.
  let proceedWithForeignLocks = false;
  if (a.target.foreignLocks.length > 0) {
    const third = await deps.ask(w, {
      type: 'warning', title: t('main.storeResolution.lockRecordsNameAnotherMachine'),
      message: t('main.storeResolution.nPluralOneOtherInThe', { n: a.target.foreignLocks.length, foreignLocks: a.target.foreignLocks.join(', ') }),
      detail: t('main.storeResolution.nothingOnThisMachineIsWriting'),
      buttons: [t('main.storeResolution.cancel'), t('main.storeResolution.restoreAnyway')], defaultId: 0, cancelId: 0, noLink: true,
    });
    if (third !== 1) return cancelled();
    proceedWithForeignLocks = true;
  }

  // PD-SESSION-005: `targetUnreadable` records the first question's confirmation over an unreadable target, sent only after it
  // was answered Restore; no second confirmation is asked for the same condition.
  const done = await svc.request({ kind: 'workspace.restore.perform', workspaceRoot: root, artifact, decisions: { identifier, proceedWithForeignLocks, ...(unreadable ? { targetUnreadable: true } : {}) } }, millis(600_000));
  if (done.kind !== 'workspace.restored') return refusal(done, t('main.storeResolution.theRestoreCouldNotBePerformed'));
  const rep = done.report;
  if (rep.ok) {
    // The workspace now resolves as the restore left it; hand the run host the store again (W-18). Under a held refusal this
    // completes the window's open, which clears the refusal and withdraws its notice (OQ-281).
    await deps.reopen(root, w);
    const kept = rep.displaced === undefined ? '' : unreadable ? ` The damaged store was kept, unchanged, at ${rep.displaced}.` : a.target.placeEmpty ? ` What was in the place for this workspace's session store was kept at ${rep.displaced}.` : ` The previous store was kept at ${rep.displaced}.`;
    deps.raiseNotice('info', t('main.storeResolution.restoredSessionsPluralOneOtherFrom', { sessions: a.artifact.sessions, takenAtUtc: a.artifact.takenAtUtc, identifierEstablished: String(rep.identifierEstablished), kept }));
    return { ok: true, value: { restoredInto: rep.restoredInto, identifierEstablished: rep.identifierEstablished } };
  }
  const why = rep.refusal
    ? rep.refusal.why === 'sessions-live' ? t('main.storeResolution.aSessionBecameLiveBeforeThe', { sessions: rep.refusal.sessions.join(', ') })
      : rep.refusal.why === 'ack-timeout' ? t('main.storeResolution.theRunHostDidNotAnswer', { boundMs: rep.refusal.boundMs, step: rep.refusal.step })
        : t('main.storeResolution.lockRecordsNameAnotherMachineNothing', { sessions: rep.refusal.sessions.join(', ') })
    : rep.error ?? t('main.storeResolution.theRestoreDidNotComplete');
  deps.raiseNotice('error', t('main.storeResolution.theRestoreWasNotPerformed'), why);
  await deps.reopen(root, w);
  return { ok: false, code: rep.refusal ? `restore.${rep.refusal.why}` : 'restore.failed', headline: t('main.storeResolution.theRestoreWasNotPerformed'), detail: why };
}

/** OQ-281: the confirmation, in the ruling's words — what was found, that it recovers nothing, where the found place is kept. */
export function establishBox(place: string, kept: string): BoxOptions {
  return {
    type: 'warning', title: t('main.storeResolution.startANewSessionStore'),
    message: t('main.storeResolution.thePlaceForThisWorkspacesSession', { place }),
    detail: t('main.storeResolution.startingANewStoreRecoversNothing', { kept }),
    buttons: [t('main.storeResolution.cancel'), t('main.storeResolution.startANewStore')], defaultId: 0, cancelId: 0, noLink: true,
  };
}

/**
 * OQ-477: the confirmation for "Set the damaged store aside and start a new one…", in the ruling's words — what was found, with
 * SQLite's report; that how many sessions it holds cannot be read ("the same" the restore's first question says of it); that it
 * recovers nothing and this machine holds no other copy; where it is kept; and the restore named as the remedy that returns
 * history (ADR-0058 part 11, steps 4 and 5), with no backup looked for.
 */
export function setAsideBox(place: string, kept: string, report: readonly string[]): BoxOptions {
  return {
    type: 'warning', title: t('main.storeResolution.setTheDamagedStoreAsideAnd'),
    message: t('main.storeResolution.theSessionStoreForThisWorkspace', { place, report: report.join('; ') }),
    detail: t('main.storeResolution.howManySessionsItHoldsCannot', { kept }),
    buttons: [t('main.storeResolution.cancel'), t('main.storeResolution.setAsideAndStartANew')], defaultId: 0, cancelId: 0, noLink: true,
  };
}

/**
 * OQ-281 / REQ-SESSION-202: "Start a new session store…". Offered only while the window's open holds `workspace.store-missing`;
 * the user is told what was found and that it recovers nothing, Cancel the default and the cancel; the service re-checks the
 * condition, keeps the found place and creates the store; the window's open is then completed. OQ-477: the same flow, under a
 * held `workspace.store-corrupt`, is "Set the damaged store aside and start a new one…" (`setAsideBox`).
 */
export async function establishFlow<W extends FlowWindow>(w: W, deps: StoreFlowDeps<W>): Promise<CommandOutcome> {
  const { root, held } = placeOf(w, deps);
  if (root === null) return { ok: false, code: 'workspace.none', headline: t('main.storeResolution.openAWorkspaceBeforeStartingIts') };
  if (held === null) return { ok: false, code: 'workspace.store-not-missing', headline: t('main.storeResolution.thisWorkspacesSessionStoreIsNot'), detail: t('main.storeResolution.aNewStoreIsStartedOnly') };
  const svc = deps.service(root);
  if (!svc) return { ok: false, code: 'workspace.none', headline: t('main.requirementsRuns.theWorkspaceServiceIsNotRunning') };
  const heldField = held === 'corrupt' ? { held } : {};
  // The damaged store's check is asked of a copy of it, at both phases (`checkStoreIntegrity`): the bound is the restore's.
  const bound = millis(held === 'corrupt' ? 120_000 : 10_000);
  const assessed = await svc.request({ kind: 'workspace.store.establish.assess', workspaceRoot: root, ...heldField }, bound);
  if (assessed.kind !== 'workspace.store.establishable') return refusal(assessed, t('main.storeResolution.aNewSessionStoreWasNot'));
  const box = held === 'corrupt' ? setAsideBox(assessed.place, assessed.kept, assessed.report ?? []) : establishBox(assessed.place, assessed.kept);
  if (await deps.ask(w, box) !== 1) return cancelled();
  const done = await svc.request({ kind: 'workspace.store.establish.perform', workspaceRoot: root, stamp: assessed.stamp, ...heldField }, millis(held === 'corrupt' ? 120_000 : 30_000));
  if (done.kind !== 'workspace.store.established') {
    const out = refusal(done, t('main.storeResolution.aNewSessionStoreWasNot'));
    deps.raiseNotice('error', t('main.storeResolution.aNewSessionStoreWasNot'), out.ok ? undefined : out.detail);
    return out;
  }
  await deps.reopen(root, w);
  deps.raiseNotice('info', t('main.storeResolution.aNewSessionStoreWasStarted'), held === 'corrupt'
    ? t('main.storeResolution.theDamagedStoreWasMovedAside', { kept: done.kept })
    : t('main.storeResolution.whatWasInThePlaceFor', { kept: done.kept }));
  return { ok: true, value: { kept: done.kept } };
}
