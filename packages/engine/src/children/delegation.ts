import type { ChildRow } from '@rotaris/store';

/**
 * The engine-owned delegation operations the `delegate`, `background_output` and `wait_for_tasks`
 * executors call (REQ-TOOLS-152/153/155/156). agent-tools declares a structurally identical port and the
 * run-host root hands one to the other; neither package imports the other. Every operation is scoped to
 * the CALLER: `parentId` is the agent making the call, and lookups never cross parents (REQ-TOOLS-155).
 */
export interface DelegateRequest {
  readonly persona: string;
  readonly taskName: string;
  readonly task: string;
  readonly dependsOn: readonly string[];
  readonly inheritedContext: readonly string[];
  readonly category: string;
  readonly runInBackground: boolean;
  /**
   * REQ-LIBRARY-098: the artifacts the caller attached explicitly, by id or slug. The engine resolves them
   * and injects the `PRIOR AGENT CONTEXT (FULL)` block into the child; the tool reports back what could not
   * be resolved. Absent where no artifact store exists (the tool then carries none).
   */
  readonly attachArtifacts?: readonly string[] | undefined;
  /**
   * PD-TOOLS-006: path patterns, relative to the workspace root in the `glob` tool's dialect, that the child claims
   * while it is live. Absent or empty claims nothing.
   */
  readonly writeScope?: readonly string[] | undefined;
  /**
   * PD-ORCH-004: the task id of the caller's own child whose report offered a continuation; the new child is recorded
   * as its continuation. Absent or empty delegates ordinary work.
   */
  readonly continuationOf?: string | undefined;
  /**
   * REQ-TOOLS-152: omit the automatic index of prior sibling artifacts (REQ-LIBRARY-097, item (3) of REQ-TOOLS-154) from
   * the child's payload. Absent or false gives it, unless the persona's `skip_auto_sibling_context` (REQ-CONFIG-107) forces
   * the same omission.
   */
  readonly suppressAutoContext?: boolean | undefined;
  /**
   * REQ-TOOLS-152's `session_id`, as PD-ORCH-005 clause 22 and PD-TOOLS-006 revision 3 rule it: the task id of a settled
   * child of the caller, which the call follows up — the child resumes from its record with `task` as its next user
   * message, under its own task id, persona, dependencies and write scope. Absent or empty delegates a new child.
   */
  readonly sessionId?: string | undefined;
  /**
   * PD-TOOLS-006 revision 6 (OQ-220): the id of the item of the caller's own todo list the delegation serves, stored with the
   * child's record. Absent or empty names none; a continuation then inherits the continued child's, and a follow-up keeps its
   * own (OQ-131: a follow-up reads no other field).
   */
  readonly todoItem?: string | undefined;
}

/**
 * REQ-TOOLS-152 / REQ-TOOLS-153 as PD-TOOLS-006 revision 5 states them: what the child will be given of the caller's
 * attachments, by the selection that assembles its block, so the tool reports it rather than guessing.
 */
export interface AttachmentOutcome {
  /** How many attachments the child is given whole. */
  readonly given: number;
  /** The ids left out because their whole body would have carried the section past `budget`. */
  readonly elidedForSize: readonly string[];
  /** The references that named no artifact. */
  readonly unresolved: readonly string[];
  /** The ids whose document could not be read. */
  readonly unreadable: readonly string[];
  /** The attached-artifact section's budget in characters (REQ-TOOLS-152's 100,000). */
  readonly budget: number;
}

/**
 * `PD-TOOLS-006` revision 9 (OQ-256): what the child will be given of the answers its hand-off fields name, as the blocks'
 * one rendering decides it — each inherited answer the stored inherited-context block cut, and, as a forecast from the reports
 * as they stand at the call, each answer of a dependency already complete that REQ-ORCH-047's block will cut when the child
 * becomes ready. `budget` is the hand-off budget in characters. Absent when nothing is cut.
 */
export interface HandOffOutcome {
  readonly inherited: readonly { readonly taskId: string; readonly name: string; readonly given: number; readonly omitted: number }[];
  readonly dependsOn: readonly { readonly taskId: string; readonly name: string; readonly given: number; readonly omitted: number }[];
  readonly budget: number;
}

export type DelegateOutcome =
  /**
   * `todoItem` (PD-TOOLS-006 revision 7, OQ-249): the item of the caller's plan the admitted delegation serves — named,
   * inherited through `continuation_of`, or kept on a `session_id` follow-up — which the caller's port marks IN_PROGRESS
   * when it is PENDING. Absent when the delegation serves none.
   */
  | { readonly status: 'queued' | 'waiting_on_dependencies' | 'waiting_on_model_slot'; readonly canonicalName: string; readonly taskId: string; readonly message: string; readonly attachments?: AttachmentOutcome | undefined; readonly todoItem?: string | undefined; readonly handOff?: HandOffOutcome | undefined }
  | { readonly status: 'rejected'; readonly canonicalName: string; readonly message: string };

export interface BackgroundOutput {
  readonly status: 'ok' | 'still_running' | 'not_found';
  readonly state: string;
  readonly text: string;
}

export interface WaitOutcome {
  readonly immediate: boolean;
  readonly requested: number;
  readonly text: string;
  /** PD-ORCH-028: a steering prompt for the caller ended the wait; `text` says so, and the tasks go on. */
  readonly steered?: true | undefined;
}

/** PD-ORCH-028: what a caller asks of its wait beside the tasks. */
export interface WaitOptions {
  /** The agent itself waits, so a steering prompt addressed to it ends the wait. A workflow waiting for its own agent leaves it out. */
  readonly steerable?: boolean | undefined;
}

export interface DelegationOps {
  delegate(parentId: string, req: DelegateRequest): Promise<DelegateOutcome>;
  backgroundOutput(parentId: string, taskId: string, detail: 'summary' | 'verbatim'): BackgroundOutput;
  /**
   * REQ-TOOLS-156: an empty list means all of the caller's active background children. PD-ORCH-005: `interrupted` when
   * the run came to rest while the caller waited, the tasks it waited on paused with it.
   */
  waitForTasks(parentId: string, taskIds: readonly string[], options?: WaitOptions): Promise<WaitOutcome | { readonly refused: string } | { readonly interrupted: string }>;
  /** For the tree and the strip. */
  children(): readonly ChildRow[];
  /**
   * PD-ORCH-019 clause 7: `parentId` started workflow `id`. While it is active the parent's resume loop waits as it waits
   * for a child. The signal aborts when the run stops or comes to rest: the workflow's script ends with it.
   */
  beginWorkflow(parentId: string, id: string): AbortSignal;
  /** PD-ORCH-019 clause 7: workflow `id` ended; the parent is resumed with `notice` as its next message. */
  endWorkflow(parentId: string, id: string, notice: string): void;
  /** The parent read workflow `id`'s ending itself (its status call), so the notice not yet sent is withdrawn. */
  acknowledgeWorkflow(parentId: string, id: string): void;
  /**
   * PD-ORCH-019 clause 6: a child a workflow started for `parentId` is the workflow's to report. It stays a child of the
   * parent for every limit and every surface; only the resume loop's per-child report is not sent for it.
   */
  claimForWorkflow(parentId: string, taskId: string): void;
}
