import { defaultSessionBranch, NEW_WORKTREE_NOTE, type ProcessReply, type ServiceAsk, type WorktreeBinding } from '@rotaris/contracts';
import type { WorktreeBindOutcome, WorktreeBindRequest } from './session-start.js';

/**
 * PD-GIT-004 (R-143) — MAIN'S HALF OF THE AGENT'S WORKTREE MOVES. The run host's `enter_worktree` and `exit_worktree`
 * tools ask; main does what only main can, keyed by the session that asked:
 *
 * 1. **It makes the tree and holds the move** (`held`). `enter_worktree` creates the worktree at once through the one
 *    binding path the start coordinator uses (`bindWorktree`), or checks the existing one it names, so the agent learns
 *    the path and the branch and a refusal reaches it while it can still act on it. Nothing moves while the run goes on:
 *    a run's fence, policy, terminal and checkpoints are built on one tree. A later call of the same run replaces an
 *    earlier one, and a tree the earlier call created and no session took is removed again.
 * 2. **It moves the session at the run's end** (`runEnded`), from the run host's own terminal `run.result`: when the run
 *    ended `completed`, the run host rebinds the session (`session.rebindWorktree`), and where the agent gave a prompt
 *    the session continues in its new tree as a message to it (`session.prompt`), so its conversation comes along. Any
 *    other end drops the move, removes a tree it created, and says so.
 * 3. **It removes the tree the session left** where `exit_worktree` asked, never with force: a tree holding uncommitted
 *    work is kept and the user is told.
 */
export type AgentWorktreeAsk = Extract<ServiceAsk, { kind: 'worktree.agentEnter' | 'worktree.agentExit' }>;

export interface AgentWorktreeDeps {
  readonly canonicalPath: (path: string) => string;
  /** `bindWorktree` over the workspace service of `root`; a workspace with no service answers a refusal. */
  readonly bind: (root: string, request: WorktreeBindRequest) => Promise<WorktreeBindOutcome>;
  /** `worktree.remove` without force through the workspace service of `root`. */
  readonly remove: (root: string, path: string) => Promise<ProcessReply>;
  /** The run host's `session.rebindWorktree`. */
  readonly rebind: (sessionId: string, worktree: WorktreeBinding | null) => Promise<ProcessReply>;
  /** The run host's `session.prompt`: the session continues where it now is. */
  readonly continueSession: (sessionId: string, prompt: string) => Promise<ProcessReply>;
  readonly raiseNotice: (severity: 'info' | 'warning', headline: string, detail?: string) => void;
  readonly log: (message: string, level?: 'info' | 'warn') => void;
}

export interface AgentWorktree {
  /** The run host's ask: the tree made or checked, and the move held for the session's run end. */
  held(ask: AgentWorktreeAsk): Promise<ProcessReply>;
  /** The run host's `run.result` for any session; one that asked for no move is ignored. */
  runEnded(sessionId: string, executionStatus: string): Promise<void>;
  /** The sessions a move is held for (tests). */
  pending(): readonly string[];
}

interface HeldMove {
  readonly root: string;
  /** The binding the session takes; null: the workspace's own folder. */
  readonly binding: WorktreeBinding | null;
  /** Remove the tree the session leaves (`exit_worktree`'s `remove`). */
  readonly removeLeft: boolean;
  readonly prompt: string | undefined;
}

/** The folder a new worktree of a session's is created under: the session's id for its default branch, as the start's isolation names it. */
export function worktreeKey(sessionId: string, branch: string | undefined): string {
  if (branch === undefined) return sessionId;
  const slug = branch.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return `${sessionId.slice(0, 8)}-${slug === '' ? 'worktree' : slug}`;
}

/** How many folders are tried for a new worktree whose own is taken. */
const FOLDER_ATTEMPTS = 20;

/** The text a session continues with: where it now works, what a new tree lacks (PD-GIT-007 clause 6), then the agent's own words. */
export function continuationPrompt(binding: WorktreeBinding | null, root: string, prompt: string): string {
  const where = binding === null ? `This session now works in the workspace folder ${root}.` : `This session now works in the worktree ${binding.worktree_path} on branch ${binding.branch}.`;
  return [where, ...(binding?.created_by_session === true ? [NEW_WORKTREE_NOTE] : []), prompt].join('\n\n');
}

export function createAgentWorktree(deps: AgentWorktreeDeps): AgentWorktree {
  const heldBySession = new Map<string, HeldMove>();
  /** A tree a held move created and no session took is taken away again, never with force. */
  const discard = async (move: HeldMove | undefined, why: string): Promise<void> => {
    if (move?.binding?.created_by_session !== true) return;
    const path = move.binding.worktree_path;
    const r = await deps.remove(move.root, path).catch((cause: Error): ProcessReply => ({ kind: 'refused', code: 'link.unreachable', headline: cause.message }));
    deps.log(`the worktree ${path} an agent created is ${r.kind === 'worktree.removed' ? 'removed' : `kept (${r.kind === 'refused' ? r.headline : r.kind})`}: ${why} (PD-GIT-004)`);
  };
  return {
    async held(ask) {
      const root = deps.canonicalPath(ask.workspaceRoot);
      let move: HeldMove;
      if (ask.kind === 'worktree.agentEnter') {
        if (ask.branch !== undefined && ask.path !== undefined) return { kind: 'refused', code: 'worktree.options', headline: 'Name either a branch for a new worktree or the path of an existing one, not both' };
        let made: WorktreeBindOutcome;
        if (ask.path !== undefined) made = await deps.bind(root, { attach: { path: deps.canonicalPath(ask.path) } });
        else {
          // PD-GIT-007 gives the session a worktree under its own id at its start, so the default folder is usually taken; the
          // next free one is used, as the default branch takes its suffix (REQ-GIT-010).
          const branch = ask.branch ?? defaultSessionBranch(ask.sessionId);
          const key = worktreeKey(ask.sessionId, ask.branch);
          let attempt = 1;
          do {
            made = await deps.bind(root, { isolation: { branch, key: attempt === 1 ? key : `${key}-${attempt}` } });
            attempt += 1;
          } while (!made.ok && made.headline.startsWith('Worktree path already exists') && attempt <= FOLDER_ATTEMPTS);
        }
        if (!made.ok) return { kind: 'refused', code: made.code, headline: made.headline, ...(made.detail === undefined ? {} : { detail: made.detail }) };
        if (deps.canonicalPath(made.binding.worktree_path) === root) return { kind: 'refused', code: 'worktree.base', headline: `${root} is the workspace's own folder; use exit_worktree to return to it` };
        move = { root, binding: made.binding, removeLeft: false, prompt: ask.prompt };
      } else {
        move = { root, binding: null, removeLeft: ask.remove, prompt: ask.prompt };
      }
      // A later call of the same run replaces the earlier one: the agent's last word stands.
      const replaced = heldBySession.get(ask.sessionId);
      heldBySession.set(ask.sessionId, move);
      if (replaced !== undefined && replaced.binding?.worktree_path !== move.binding?.worktree_path) await discard(replaced, 'a later call of the same run replaced it');
      const target = move.binding?.worktree_path ?? root;
      deps.log(`an agent of session ${ask.sessionId} asked to move to ${target}${move.binding === null ? '' : ` on ${move.binding.branch} (${move.binding.created_by_session ? 'created' : 'existing'})`}; held for the run's end (PD-GIT-004)`);
      return { kind: 'worktree.agentHeld', path: target, branch: move.binding?.branch ?? null };
    },
    async runEnded(sessionId, executionStatus) {
      const move = heldBySession.get(sessionId);
      if (move === undefined) return;
      heldBySession.delete(sessionId);
      const target = move.binding?.worktree_path ?? move.root;
      if (executionStatus !== 'completed') {
        deps.log(`the move of session ${sessionId} to ${target} is dropped: its run came to rest ${executionStatus} (PD-GIT-004)`);
        deps.raiseNotice('info', 'The session stayed where it was', `The run that asked to move to ${target} did not complete (${executionStatus}).`);
        await discard(move, 'its run did not complete');
        return;
      }
      const rebound = await deps.rebind(sessionId, move.binding).catch((cause: Error): ProcessReply => ({ kind: 'refused', code: 'run-host.unreachable', headline: cause.message }));
      if (rebound.kind !== 'session.worktreeRebound') {
        const why = rebound.kind === 'refused' ? rebound.detail ?? rebound.headline : `unexpected reply ${rebound.kind}`;
        deps.log(`session ${sessionId} did not move to ${target}: ${why} (PD-GIT-004)`, 'warn');
        deps.raiseNotice('warning', 'The session stayed where it was', why);
        await discard(move, 'the session did not take it');
        return;
      }
      deps.log(`session ${sessionId} moved to ${target} at its run's end (PD-GIT-004)`);
      const left = rebound.previous;
      if (move.removeLeft && left !== null) {
        if (!left.created_by_session) deps.log(`the worktree ${left.worktree_path} session ${sessionId} left was attached, not created by it, so it is kept (PD-GIT-004)`);
        else {
          const removed = await deps.remove(move.root, left.worktree_path).catch((cause: Error): ProcessReply => ({ kind: 'refused', code: 'link.unreachable', headline: cause.message }));
          if (removed.kind === 'worktree.removed') deps.log(`the worktree ${left.worktree_path} session ${sessionId} left is removed; branch ${left.branch} stays (PD-GIT-004)`);
          else deps.raiseNotice('info', 'The worktree was kept', `${left.worktree_path} was not removed: ${removed.kind === 'refused' ? removed.headline : removed.kind}. Its branch ${left.branch} is unchanged.`);
        }
      }
      if (move.prompt === undefined) return;
      const continued = await deps.continueSession(sessionId, continuationPrompt(move.binding, move.root, move.prompt)).catch((cause: Error): ProcessReply => ({ kind: 'refused', code: 'run-host.unreachable', headline: cause.message }));
      if (continued.kind === 'refused') {
        deps.log(`session ${sessionId} moved to ${target} but did not continue: ${continued.detail ?? continued.headline}`, 'warn');
        deps.raiseNotice('warning', 'The session moved but did not continue', [continued.headline, continued.detail].filter(Boolean).join(': '));
      }
    },
    pending: () => [...heldBySession.keys()],
  };
}
