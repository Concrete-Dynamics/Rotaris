import { t } from '@rotaris/i18n';
import { ImprovementPreparationSchema, ImprovementRollbackPreviewSchema, ImprovementRollbackResultSchema, type ImprovementArtifactRecord, type ProposalStatus } from '@rotaris/contracts';
import { buildImprovementExport, writeImprovementExport, type ImprovementExportHistory } from '../improvement-export.js';
import { canonicalPath } from '@rotaris/platform';
import { millis, toIsoUtc } from '@rotaris/kernel';
import { randomUUID } from 'node:crypto';
import { refusal, type CommandContext, type CommandHandlers } from './context.js';

/** PD-LIBRARY-002 revision 2, clause (e): the reason a further retrospective gesture is refused, on every surface. */
export const RETROSPECTIVE_PENDING_REASON = () => t('main.commands.improvements.aRetrospectiveIsAlreadyQueuedOr');

/**
 * IMPROVEMENTS — the proposal run, its review, the rollback and the export (ADR-0052, REQ-IMPROVE-*). The
 * coordinator main holds does the work; these handlers start it, read it back, and keep the undo that lets a
 * decision be taken back before the artifact is closed.
 */
export function improvementsCommands(
  ctx: Pick<CommandContext, 'chooseExportPath' | 'clocks' | 'enqueueImprovement' | 'improvementActivity' | 'improvementRuns' | 'improvementUndo' | 'libraryRevision' | 'log' | 'notices' | 'raiseNotice' | 'raiseTransient' | 'retrospectivePending' | 'runHost' | 'services'>,
): Pick<CommandHandlers, 'improvements.start' | 'improvements.retrospective' | 'improvements.activity' | 'improvements.rollbackPreview' | 'improvements.rollback' | 'improvements' | 'improvements.undoReview' | 'improvements.export'> {
  const { chooseExportPath, clocks, enqueueImprovement, improvementActivity, improvementRuns, improvementUndo, libraryRevision, log, notices, raiseNotice, raiseTransient, retrospectivePending, runHost, services } = ctx;
  /** PD-LIBRARY-002 revision 2 (e): the workspaces whose retrospective is being captured, before the FIFO holds it. */
  const capturing = new Set<string>();
  return {
    /**
     * PD-LIBRARY-002: the second analysis pass, and the ONLY way it ever starts — a person raised this command
     * from one of its three surfaces. No run completion, no schedule and no agent reaches it, because the pass
     * spends the owner's money. The run host captures the evidence; the job then rides the same FIFO, the same
     * analyst and the same save path as the post-run pass, so nothing downstream of here knows it exists.
     */
    'improvements.retrospective': async (_req, { w, awaitWorkspace }) => {
      await awaitWorkspace();
      if (!w.workspaceId || w.workspace === '(no workspace)') return { ok: false, code: 'workspace.none', headline: t('main.commands.improvements.openAWorkspaceBeforeLookingBack') };
      const workspaceId = w.workspaceId;
      /*
       * PD-LIBRARY-002 revision 2, clause (e) (OQ-236): a retrospective already queued or running in this workspace —
       * or being captured for it, which the FIFO does not hold yet — refuses a further gesture with ONE info notice and
       * queues nothing: a second pass over an unchanged record reads the same evidence, and duplicate suppression would
       * discard its proposals after the owner had paid for them. This is the palette's refusal; the two buttons are
       * already unavailable in that state. A post-run analysis refuses nothing: the press queues behind it.
       */
      if (retrospectivePending(workspaceId) || capturing.has(workspaceId)) {
        raiseNotice('info', RETROSPECTIVE_PENDING_REASON(), t('main.commands.improvements.itWillFinishOnItsOwn'));
        return { ok: false, code: 'retrospective.pending', headline: RETROSPECTIVE_PENDING_REASON() };
      }
      capturing.add(workspaceId);
      const captured = await runHost
        .request({ kind: 'retrospective.capture', workspaceId, workspaceRoot: canonicalPath(w.workspace) }, millis(30_000))
        .catch((cause: Error) => ({ kind: 'refused' as const, code: 'retrospective.capture', headline: t('main.commands.improvements.theRetrospectiveCouldNotBeStarted'), detail: cause.message }));
      // Released in the same turn as the enqueue below, so no gesture can fall between the capture and the FIFO.
      capturing.delete(workspaceId);
      if (captured.kind !== 'retrospective.captured') {
        const detail = captured.kind === 'refused' ? [captured.headline, captured.detail].filter(Boolean).join(': ') : `unexpected reply ${captured.kind}`;
        /*
         * REQ-LIBRARY-037 with PD-LIBRARY-002: ONE informational notice per gesture, not one per workspace —
         * the user asked for this pass by name, so each asking is answered. The action opens the settings
         * category holding the slot that would resolve it.
         */
        if (captured.kind === 'refused' && captured.code === 'retrospective.no-model') {
          raiseNotice('info', t('main.commands.improvements.theRetrospectiveNeedsAModel'), t('main.commands.improvements.chooseARetrospectiveOrMediumModel'), [{ label: t('main.commands.improvements.openModelsSettings'), action: { kind: 'open-settings', category: 'models' } }]);
          return { ok: false, code: captured.code, headline: captured.headline, detail };
        }
        /*
         * PD-LIBRARY-002 revision 5 (OQ-300, ruled under R-072): the lease left the entry provider unresolved. REQ-WORKSPACE-137's
         * refusal, worded for the retrospective by the run host, posted per gesture as an error notice titled with its headline,
         * its detail the body, carrying the action REQ-WORKSPACE-152 (2) gives that requirement's refusals.
         */
        if (captured.kind === 'refused' && captured.code === 'session.provider-auth') {
          raiseNotice('error', captured.headline, captured.detail, [{ label: t('main.commands.improvements.openModelsSettings'), action: { kind: 'open-settings', category: 'models' } }]);
          return refusal(captured, captured.headline);
        }
        if (captured.kind === 'refused' && captured.code === 'retrospective.no-evidence') {
          raiseNotice('info', t('main.commands.improvements.thereIsNothingToLookBack'), t('main.commands.improvements.thisWorkspaceHasNoSessionsPrompts'));
          return { ok: false, code: captured.code, headline: captured.headline, detail };
        }
        raiseNotice('error', t('main.commands.improvements.theRetrospectiveCouldNotBeStarted'), detail);
        return refusal(captured, t('main.commands.improvements.theRetrospectiveCouldNotBeStarted'));
      }
      enqueueImprovement(captured.job);
      log(`retrospective ${captured.job.artifact_id} queued over ${captured.job.considered_session_ids.length} session(s)`);
      return { ok: true, value: { artifactId: captured.job.artifact_id, sessions: captured.job.considered_session_ids.length } };
    },
    /*
     * PD-LIBRARY-002 revision 2, clause (e) (OQ-236): the activity as it stands, read by a main window as it mounts, after it
     * has subscribed to `improvement:activity`. Answered once the window's workspace is open, its `retrospective_pending` that
     * workspace's alone, by the per-window rule a publication follows; a window holding no workspace is told none is pending.
     * The push main sends a window that has just opened a workspace (`workspaceOpened`) can reach a renderer that has not
     * subscribed yet, and is then lost; this read is what a new window draws its first state from
     * (docs/archive/defects/a-window-opened-while-a-retrospective-is-pending-shows-it-as-not-pending-until-the-next-publication.md).
     */
    'improvements.activity': async (_req, { w, awaitWorkspace }) => {
      await awaitWorkspace();
      const pending = w.workspaceId !== undefined && w.workspaceId !== '' && retrospectivePending(w.workspaceId);
      return { ok: true, value: { ...improvementActivity(), retrospective_pending: pending } };
    },
    // ---- Part X: the saved prompts (REQ-LIBRARY-137/138). Relayed to the run host, which owns the store, exactly
    // as `timeline.append` is; main adds the library revision (REQ-LIBRARY-105) and REQ-LIBRARY-138's failure notice. ----
    'improvements.start': async (req, { w, awaitWorkspace }) => {
      await awaitWorkspace();
      if (!w.workspaceId || w.workspace === '(no workspace)') return { ok: false, code: 'workspace.none', headline: t('main.commands.improvements.openAWorkspaceBeforeStartingAn') };
      const root = canonicalPath(w.workspace);
      const svc = services.get(root);
      if (!svc) return { ok: false, code: 'workspace.none', headline: t('main.requirementsRuns.theWorkspaceServiceIsNotRunning') };
      const preparedReply = await svc.link.request({ kind: 'improvements.command', workspaceRoot: root, command: { action: 'prepare', artifact_id: req.artifactId } }, millis(320_000)).catch((cause: Error) => ({ kind: 'refused' as const, code: 'improvements.prepare', headline: t('main.commands.improvements.theImprovementRunCouldNotBe'), detail: cause.message }));
      if (preparedReply.kind !== 'improvements.result') {
        raiseNotice('error', t('main.commands.improvements.theImprovementRunCouldNotBe'), preparedReply.kind === 'refused' ? [preparedReply.headline, preparedReply.detail].filter(Boolean).join(': ') : `unexpected reply ${preparedReply.kind}`);
        return refusal(preparedReply, t('main.commands.improvements.theImprovementRunCouldNotBe'));
      }
      const parsed = ImprovementPreparationSchema.safeParse(preparedReply.value);
      if (!parsed.success) {
        const detail = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
        raiseNotice('error', t('main.commands.improvements.theImprovementRunCouldNotBe'), detail);
        return { ok: false, code: 'improvements.preparation-invalid', headline: t('main.commands.improvements.theImprovementRunCouldNotBe'), detail };
      }
      const prepared = parsed.data;
      libraryRevision.bump('improvement-artifacts');
      for (const gate of prepared.gate_results) {
        const detail = gate.detail === null ? undefined : gate.detail;
        raiseNotice(gate.outcome === 'failed' || gate.outcome === 'invalid' ? 'warning' : 'info', `${gate.proposal_id}: ${gate.outcome}`, detail);
      }
      if (prepared.checkpoint === null && prepared.checkpoint_reason !== null) raiseNotice('warning', t('main.commands.improvements.improvementHasNoRollbackPoint', { artifactId: req.artifactId }), prepared.checkpoint_reason);
      if (prepared.plan.phases.length === 0) {
        raiseTransient(w, 'ok', t('main.commands.improvements.appliedApprovedGateProposalsFrom', { artifactId: req.artifactId }), t('main.commands.improvements.theArtifactContainedNoApprovedAgent'));
        return { ok: true, value: { sessionId: null, gateOnly: true } };
      }
      // REQ-LIBRARY-060: the plan as the builder shaped it, each task under its proposal's id. Those ids are the request's,
      // not the session's: the engine gives the session's todo backend ids when it creates it (`Todo.seeded`, REQ-CHAT-089),
      // and the proposal stays named in each task's payload (REQ-LIBRARY-061).
      const initialTodo = {
        schema_version: 1 as const,
        phases: prepared.plan.phases.map((phase) => ({ name: phase.name, tasks: phase.tasks.map((task) => ({ id: task.proposal_id, text: task.payload, state: 'pending' as const, consecutiveRetries: 0 as const })) })),
      };
      // ADR-0019: an unanswered run host refuses the start rather than throwing out of the command (R0-2).
      const started = await runHost.request({ kind: 'session.start', workspaceId: w.workspaceId, prompt: prepared.prompt, runType: 'improvement_run', initialTodo }, millis(320_000)).catch((cause: Error) => ({ kind: 'refused' as const, code: 'run-host.unreachable', headline: t('main.commands.improvements.theImprovementRunCouldNotBe2'), detail: cause.message }));
      if (started.kind !== 'session.started') {
        raiseNotice('error', t('main.commands.improvements.theImprovementRunCouldNotBe2'), started.kind === 'refused' ? [started.headline, started.detail].filter(Boolean).join(': ') : `unexpected reply ${started.kind}`);
        return refusal(started, t('main.commands.improvements.theImprovementRunCouldNotBe2'));
      }
      improvementRuns.set(started.sessionId, { artifactId: req.artifactId, workspaceRoot: root });
      await notices.clearForRunStart(started.sessionId);
      w.personaWindows.destroyAll('a new session started');
      log(`improvement ${req.artifactId} started as session ${started.sessionId}`);
      return { ok: true, value: { sessionId: started.sessionId, gateOnly: false } };
    },
    'improvements.rollbackPreview': async (req, { w, awaitWorkspace }) => {
      await awaitWorkspace();
      if (!w.workspaceId || w.workspace === '(no workspace)') return { ok: false, code: 'workspace.none', headline: t('main.commands.improvements.openAWorkspaceBeforePreviewingAn') };
      const root = canonicalPath(w.workspace);
      const svc = services.get(root);
      if (!svc) return { ok: false, code: 'workspace.none', headline: t('main.requirementsRuns.theWorkspaceServiceIsNotRunning') };
      const reply = await svc.link.request({ kind: 'improvements.command', workspaceRoot: root, command: { action: 'rollback-preview', artifact_id: req.artifactId } }, millis(120_000)).catch((cause: Error) => ({ kind: 'refused' as const, code: 'improvements.preview', headline: t('main.commands.improvements.theRollbackPreviewCouldNotBe'), detail: cause.message }));
      if (reply.kind !== 'improvements.result') return refusal(reply, t('main.commands.improvements.theRollbackPreviewCouldNotBe'));
      const parsed = ImprovementRollbackPreviewSchema.safeParse(reply.value);
      return parsed.success ? { ok: true, value: parsed.data } : { ok: false, code: 'improvements.preview-invalid', headline: t('main.commands.improvements.theRollbackPreviewCouldNotBe'), detail: parsed.error.message };
    },
    'improvements.rollback': async (req, { w, awaitWorkspace }) => {
      await awaitWorkspace();
      if (!w.workspaceId || w.workspace === '(no workspace)') return { ok: false, code: 'workspace.none', headline: t('main.commands.improvements.openAWorkspaceBeforeRollingBack') };
      const root = canonicalPath(w.workspace);
      const svc = services.get(root);
      if (!svc) return { ok: false, code: 'workspace.none', headline: t('main.requirementsRuns.theWorkspaceServiceIsNotRunning') };
      const reply = await svc.link.request({ kind: 'improvements.command', workspaceRoot: root, command: { action: 'rollback', artifact_id: req.artifactId, force: req.force } }, millis(320_000)).catch((cause: Error) => ({ kind: 'refused' as const, code: 'improvements.rollback', headline: t('main.commands.improvements.theImprovementRollbackCouldNotBe'), detail: cause.message }));
      if (reply.kind !== 'improvements.result') {
        raiseNotice('error', t('main.commands.improvements.theImprovementRollbackCouldNotBe'), reply.kind === 'refused' ? [reply.headline, reply.detail].filter(Boolean).join(': ') : `unexpected reply ${reply.kind}`);
        return refusal(reply, t('main.commands.improvements.theImprovementRollbackCouldNotBe'));
      }
      const parsed = ImprovementRollbackResultSchema.safeParse(reply.value);
      if (!parsed.success) return { ok: false, code: 'improvements.rollback-invalid', headline: t('main.commands.improvements.theImprovementRollbackCouldNotBe'), detail: parsed.error.message };
      const result = parsed.data;
      libraryRevision.bump('improvement-artifacts');
      if (!result.restored) {
        const detail = result.blocked_reason ?? t('main.commands.improvements.improvementCouldNotBeRolledBack', { artifactId: req.artifactId });
        raiseNotice('error', t('main.commands.improvements.improvementWasNotRolledBack', { artifactId: req.artifactId }), detail);
      } else if (result.warning !== null) {
        raiseNotice('warning', t('main.commands.improvements.improvementWasRolledBackWithA', { artifactId: req.artifactId }), result.warning);
      } else {
        const ids = result.reset_proposal_ids.length === 0 ? t('main.commands.improvements.noProposalStatusesChanged') : t('main.commands.improvements.returnedToPendingReview', { reset_proposal_ids: result.reset_proposal_ids.join(', ') });
        raiseNotice('success', t('main.commands.improvements.rolledBackImprovement', { artifactId: req.artifactId }), t('main.commands.improvements.changedFilesPluralOneOtherChanged', { changed_files: result.changed_files, ids, ref: result.safety_checkpoint?.ref ?? 'recorded' }));
      }
      return { ok: true, value: result };
    },
    'improvements': async (req, { w, awaitWorkspace }) => {
      await awaitWorkspace();
      if (!w.workspaceId || w.workspace === '(no workspace)') return { ok: false, code: 'workspace.none', headline: t('main.commands.improvements.openAWorkspaceBeforeReadingImprovement') };
      const svc = services.get(canonicalPath(w.workspace));
      if (!svc) return { ok: false, code: 'workspace.none', headline: t('main.requirementsRuns.theWorkspaceServiceIsNotRunning') };
      const root = canonicalPath(w.workspace);
      const command = req.command;
      const reply = await svc.link.request({ kind: 'improvements.command', workspaceRoot: root, command }, millis(10_000)).catch((cause: Error) => ({ kind: 'refused' as const, code: 'improvements.failed', headline: t('main.commands.improvements.theImprovementStoreCouldNotBe'), detail: cause.message }));
      if (reply.kind !== 'improvements.result') {
        const headline = command.action === 'list' || command.action === 'get' || command.action === 'history' ? 'The improvement artifacts could not be read' : 'Could not update proposal';
        raiseNotice('error', headline, reply.kind === 'refused' ? [reply.headline, reply.detail].filter(Boolean).join(': ') : `unexpected reply ${reply.kind}`);
        return refusal(reply, headline);
      }
      if (reply.changed === true) libraryRevision.bump('improvement-artifacts');
      if (command.action === 'review' && reply.changed === true) {
        const result = reply.value as { previous: ProposalStatus; current: ProposalStatus; record: ImprovementArtifactRecord };
        const proposal = result.record.artifact.proposals.find((candidate) => candidate.id === command.request.proposal_id);
        const undoId = randomUUID();
        improvementUndo.set(undoId, { artifactId: command.request.artifact_id, proposalId: command.request.proposal_id, previous: result.previous, current: result.current, summary: proposal?.summary ?? command.request.proposal_id });
        raiseNotice('success', t('main.commands.improvements.proposalMarked', { current: result.current.replaceAll('_', ' ') }), proposal?.summary, [{ label: t('main.commands.improvements.undo'), action: { kind: 'revert-proposal-review', id: undoId } }]);
      } else if (command.action === 'edit' && reply.changed === true) raiseTransient(w, 'ok', t('main.commands.improvements.proposalUpdated'));
      else if (command.action === 'delete' && reply.changed === true) raiseTransient(w, 'ok', t('main.commands.improvements.proposalDeleted'));
      return { ok: true, value: reply.value };
    },
    'improvements.undoReview': async (req, { w, awaitWorkspace }) => {
      const undo = improvementUndo.get(req.id);
      if (!undo) return { ok: false, code: 'improvements.undo-spent', headline: t('main.commands.improvements.thisProposalReviewCanNoLonger') };
      improvementUndo.delete(req.id);
      await awaitWorkspace();
      if (!w.workspaceId || w.workspace === '(no workspace)') return { ok: false, code: 'workspace.none', headline: t('main.commands.improvements.openTheProposalWorkspaceBeforeUndoing') };
      const svc = services.get(canonicalPath(w.workspace));
      if (!svc) return { ok: false, code: 'workspace.none', headline: t('main.requirementsRuns.theWorkspaceServiceIsNotRunning') };
      const root = canonicalPath(w.workspace);
      const loaded = await svc.link.request({ kind: 'improvements.command', workspaceRoot: root, command: { action: 'get', artifact_id: undo.artifactId } }, millis(10_000)).catch(() => null);
      if (loaded?.kind !== 'improvements.result') {
        raiseNotice('warning', t('main.commands.improvements.proposalIsGone', { proposalId: undo.proposalId }), t('main.commands.improvements.theUndoWroteNothing'));
        libraryRevision.bump('improvement-artifacts');
        return { ok: false, code: 'improvements.undo-gone', headline: t('main.commands.improvements.proposalIsGone', { proposalId: undo.proposalId }) };
      }
      const record = loaded.value as ImprovementArtifactRecord;
      const proposal = record.artifact.proposals.find((candidate) => candidate.id === undo.proposalId);
      if (!proposal) {
        raiseNotice('warning', t('main.commands.improvements.proposalIsGone', { proposalId: undo.proposalId }), t('main.commands.improvements.theUndoWroteNothing'));
        libraryRevision.bump('improvement-artifacts');
        return { ok: false, code: 'improvements.undo-gone', headline: t('main.commands.improvements.proposalIsGone', { proposalId: undo.proposalId }) };
      }
      if (proposal.status !== undo.current) {
        raiseNotice('warning', t('main.commands.improvements.proposalHasSinceChanged2', { proposalId: undo.proposalId }), t('main.commands.improvements.itsCurrentStatusIsTheUndo', { status: proposal.status.replaceAll('_', ' ') }));
        libraryRevision.bump('improvement-artifacts');
        return { ok: false, code: 'improvements.undo-stale', headline: t('main.commands.improvements.proposalHasSinceChanged', { proposalId: undo.proposalId }), detail: t('main.commands.improvements.itsCurrentStatusIs', { status: proposal.status }) };
      }
      const restored = await svc.link.request({ kind: 'improvements.command', workspaceRoot: root, command: { action: 'review', request: { artifact_id: undo.artifactId, proposal_id: undo.proposalId, status: undo.previous, expected_versions_due: record.versions_due } } }, millis(10_000)).catch(() => null);
      if (restored?.kind !== 'improvements.result') {
        raiseNotice('error', t('main.commands.improvements.couldNotUpdateProposal'), restored?.kind === 'refused' ? [restored.headline, restored.detail].filter(Boolean).join(': ') : t('main.commands.improvements.theUndoCouldNotBeStored'));
        return { ok: false, code: 'improvements.undo-failed', headline: t('main.commands.improvements.couldNotUpdateProposal') };
      }
      libraryRevision.bump('improvement-artifacts');
      raiseTransient(w, 'ok', t('main.commands.improvements.proposalReturnedTo', { previous: undo.previous.replaceAll('_', ' ') }), undo.summary);
      return { ok: true, value: restored.value };
    },
    'improvements.export': async (req, { w, awaitWorkspace }) => {
      await awaitWorkspace();
      if (!w.workspaceId || w.workspace === '(no workspace)') return { ok: false, code: 'workspace.none', headline: t('main.commands.improvements.openAWorkspaceBeforeExportingImprovement') };
      const svc = services.get(canonicalPath(w.workspace));
      if (!svc) return { ok: false, code: 'workspace.none', headline: t('main.requirementsRuns.theWorkspaceServiceIsNotRunning') };
      const root = canonicalPath(w.workspace);
      const read = await svc.link.request({ kind: 'improvements.command', workspaceRoot: root, command: req.artifactId === undefined ? { action: 'list' } : { action: 'get', artifact_id: req.artifactId } }, millis(10_000)).catch(() => null);
      if (read?.kind !== 'improvements.result') {
        const reason = read?.kind === 'refused' ? [read.headline, read.detail].filter(Boolean).join(': ') : t('main.commands.improvements.theImprovementStoreDidNotAnswer');
        raiseNotice('error', t('main.commands.improvements.theImprovementArtifactsCouldNotBe'), reason);
        return { ok: false, code: 'improvements.export-read', headline: t('main.commands.improvements.theImprovementArtifactsCouldNotBe'), detail: reason };
      }
      const records = req.artifactId === undefined ? read.value as ImprovementArtifactRecord[] : [read.value as ImprovementArtifactRecord];
      const histories = new Map<string, ImprovementExportHistory>();
      for (const record of records) {
        const history = await svc.link.request({ kind: 'improvements.command', workspaceRoot: root, command: { action: 'history', artifact_id: record.artifact.artifact_id } }, millis(10_000)).catch(() => null);
        if (history?.kind !== 'improvements.result') {
          const reason = history?.kind === 'refused' ? [history.headline, history.detail].filter(Boolean).join(': ') : t('main.commands.improvements.historyForCouldNotBeRead', { artifact_id: record.artifact.artifact_id });
          raiseNotice('error', t('main.commands.improvements.theImprovementArtifactsCouldNotBe'), reason);
          return { ok: false, code: 'improvements.export-history', headline: t('main.commands.improvements.theImprovementArtifactsCouldNotBe'), detail: reason };
        }
        histories.set(record.artifact.artifact_id, history.value as ImprovementExportHistory);
      }
      const destination = await chooseExportPath(w.win, { title: req.artifactId === undefined ? t('main.commands.improvements.exportImprovementArtifacts') : t('main.commands.improvements.export', { artifactId: req.artifactId }), defaultPath: req.artifactId === undefined ? 'rotaris-improvements.json' : `${req.artifactId}.json`, filters: [{ name: 'JSON', extensions: ['json'] }] });
      if (destination === null) return { ok: true, value: { cancelled: true } };
      const document = buildImprovementExport(records, histories, toIsoUtc(clocks.wall.instant()), req.artifactId);
      const written = await writeImprovementExport(destination, document, clocks.timers);
      if (!written.ok) {
        raiseNotice('error', t('main.commands.improvements.theImprovementArtifactsCouldNotBe'), written.reason);
        return { ok: false, code: 'improvements.export-write', headline: t('main.commands.improvements.theImprovementArtifactsCouldNotBe'), detail: written.reason };
      }
      raiseTransient(w, 'ok', t('main.commands.improvements.exportedImprovementNPluralOneOther', { n: records.length }), destination);
      return { ok: true, value: { cancelled: false, destination, bytes: written.bytes } };
    },
  };
}
