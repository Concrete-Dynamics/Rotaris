import { countNoun, HAND_OFF_BUDGET } from '@rotaris/kernel';
import { z } from 'zod';
import { grantsOn, type Facet } from '../registry.js';
import { errorObservation, INTERRUPTED_FAILURE_KIND, observation, type ToolExecutor } from './types.js';

/**
 * REQ-TOOLS-152/153/155/156: the three delegation tools over a port the engine fills. What the caller
 * observes is REQ-TOOLS-153's two-line rendering; `delegate` never suspends the parent;
 * `run_in_background: false` enrols the parent in the one waiting mechanism as if it had called
 * `wait_for_tasks` with the returned id.
 */
/**
 * PD-TOOLS-006 revision 5 (REQ-TOOLS-152, REQ-TOOLS-153): what the child will be given of the caller's attachments, as the
 * engine's one selection decides it — the count carried whole, the ids left out for size under `budget` characters, the
 * references that resolved to nothing and the ids whose document could not be read.
 */
export interface AttachmentReport {
  given: number;
  elidedForSize: readonly string[];
  unresolved: readonly string[];
  unreadable: readonly string[];
  budget: number;
}

/**
 * REQ-TOOLS-153's attachment warning, as PD-TOOLS-006 revision 5 states its content: how many attachments the child is given
 * whole; how many were left out for size, by id, with the budget; and the references and documents that failed. The wording
 * is the implementation's. Until 2026-10-07 it said "N artifacts were attached to its context", counting the references that
 * resolved before the budget applied, so a caller could be told of an artifact its child never received.
 */
export function attachmentWarnings(a: AttachmentReport): readonly string[] {
  const warnings: string[] = [];
  const wereWas = (n: number) => (n === 1 ? 'was' : 'were');
  warnings.push(a.given > 0
    ? `${countNoun(a.given, 'attached artifact')} will be given to the child whole.`
    : 'No attached artifact will be given to the child.');
  if (a.elidedForSize.length > 0) {
    const n = a.elidedForSize.length;
    warnings.push(`${countNoun(n, 'attached artifact')} ${wereWas(n)} left out for size, because ${n === 1 ? 'its' : 'each'} whole body would carry the ${a.budget.toLocaleString('en-US')}-character attachment budget past its limit: ${a.elidedForSize.join(', ')}; the child is told and can fetch ${n === 1 ? 'it' : 'them'} with artifact_read.`);
  }
  if (a.unresolved.length > 0) warnings.push(`${countNoun(a.unresolved.length, 'attachment')} could not be resolved: ${a.unresolved.join(', ')}.`);
  if (a.unreadable.length > 0) warnings.push(`The document of ${countNoun(a.unreadable.length, 'attached artifact')} could not be read: ${a.unreadable.join(', ')}.`);
  return warnings;
}

/**
 * `PD-TOOLS-006` revision 9 (OQ-256, ruled 2026-10-13 under R-072): what the child will be given of the answers its hand-off
 * fields name, as the engine's one rendering decides it — each inherited answer the stored block cut, and a forecast for each
 * dependency already complete whose answer REQ-ORCH-047's block will cut, with the budget in characters.
 */
export interface HandOffReport {
  inherited: readonly { taskId: string; name: string; given: number; omitted: number }[];
  dependsOn: readonly { taskId: string; name: string; given: number; omitted: number }[];
  budget: number;
}

/**
 * `PD-TOOLS-006` revision 9 (d): the warning, beside revision 5's attachment warning (REQ-TOOLS-153's "any attachment warning"),
 * naming each answer a hand-off cut and how much of it is omitted. A `depends_on` warning is a forecast: that block is assembled
 * when the child becomes ready, and the marker in the child's payload is the record. None when nothing is cut.
 */
export function handOffWarnings(h: HandOffReport): readonly string[] {
  const budget = `${h.budget.toLocaleString('en-US')}-character hand-off budget`;
  return [
    ...h.inherited.map((c) => `The inherited answer of ${c.name} (${c.taskId}) is longer than the ${budget} allows: the child is given ${c.given} characters of it and ${c.omitted} ${c.omitted === 1 ? 'is' : 'are'} omitted; the child is told, and nothing it can reach holds the rest.`),
    ...h.dependsOn.map((c) => `As the reports stand now, the answer of ${c.name} (${c.taskId}), which this child depends on, will reach it cut to ${c.given} characters under the ${budget}, ${c.omitted} omitted; the child is told.`),
  ];
}

export interface DelegationPort {
  delegate(parentId: string, req: { persona: string; taskName: string; task: string; dependsOn: readonly string[]; inheritedContext: readonly string[]; category: string; runInBackground: boolean; attachArtifacts: readonly string[]; writeScope: readonly string[]; continuationOf?: string | undefined; suppressAutoContext?: boolean | undefined; sessionId?: string | undefined; todoItem?: string | undefined }): Promise<
    | { status: 'queued' | 'waiting_on_dependencies' | 'waiting_on_model_slot'; canonicalName: string; taskId: string; message: string; attachments?: AttachmentReport | undefined; todoItem?: string | undefined; handOff?: HandOffReport | undefined }
    | { status: 'rejected'; canonicalName: string; message: string }
  >;
  backgroundOutput(parentId: string, taskId: string, detail: 'summary' | 'verbatim'): { status: 'ok' | 'still_running' | 'not_found'; state: string; text: string };
  /** PD-ORCH-005: `interrupted` when the run came to rest while the caller waited — the tasks waited on were paused with it. */
  /** PD-ORCH-028: with `steerable`, a steering prompt for the caller ends the wait too, and `text` says so. */
  waitForTasks(parentId: string, taskIds: readonly string[], options?: { readonly steerable?: boolean | undefined }): Promise<{ immediate: boolean; requested: number; text: string } | { refused: string } | { interrupted: string }>;
}

/**
 * `PD-TOOLS-006` revision 9 (OQ-257, ruled 2026-10-13 under R-072): `delegate`'s write-scope sentence ties file-writing work to a
 * persona whose catalogue entry writes workspace files, and says a scope given to any other persona is refused. It names no
 * persona: the facts are the catalogue's. The persona, not the scope, is the condition, so a habitual scope on a non-writer
 * still meets revision 3's refusal rather than being dropped.
 *
 * The sentence it replaces, kept beside it with its reason: "When the child will write files, give write_scope: path globs
 * relative to the workspace root (for example src/api/**); while the child runs, no other agent of this run may write into
 * those paths with write_file or haet_edit." It made the task the condition and never the persona, and in the duress live run
 * at 552d346 the coordinator gave `architect` a scope for `docs/decisions.md` by that habit (#92, refused in 5 ms; finding V2,
 * docs/archive/defects/the-routing-sentence-did-not-stop-a-write-scope-for-architect.md).
 */
export const WRITE_SCOPE_SENTENCE = 'Work that writes files goes to a persona whose entry above writes workspace files; give that child write_scope: path globs relative to the workspace root (for example src/api/**); while the child runs, no other agent of this run may write into those paths with write_file or haet_edit. A write_scope given to any other persona is refused and nothing is started.';

/** `PD-TOOLS-006` revision 9 (OQ-257): the `write_scope` field's own description in the offered schema. */
export const WRITE_SCOPE_FIELD_SENTENCE = "The paths this child will write; only a persona whose entry in delegate's list writes workspace files may be given them.";

/**
 * `PD-TOOLS-006` revision 9 (e) (OQ-256): what each hand-off field carries, so a caller choosing one knows a long answer arrives
 * whole and an artifact body travels by `attach_artifacts`.
 */
export const HAND_OFF_SENTENCE = `depends_on and inherited_context each carry the whole answer of every task they name, up to ${HAND_OFF_BUDGET.toLocaleString('en-US')} characters per field (a longer answer is cut, and both you and the child are told); attach_artifacts carries artifact bodies.`;

/**
 * `PD-TOOLS-006` revision 10 (OQ-334, ruled 2026-10-15 under R-072): the run keeps every ended child's report as a `child_report`
 * artifact (REQ-LIBRARY-092), and the caller is told so, and told to ask a child to publish only where its entry says it publishes
 * artifacts. Fixed, naming no persona; rendered only where the caller's run holds an artifact store, since a run without one keeps
 * no report artifact. Before it nothing the coordinator was offered said so, and in the default live run at 3c03287 it briefed a
 * codebase-analyst "Publish your findings as an artifact" (d0c3a7f0 #5), whose child invented `artifact_write` (#10, finding F10,
 * docs/archive/defects/a-coordinator-briefs-a-codebase-analyst-to-publish-an-artifact-it-holds-no-tool-for.md).
 */
export const REPORT_ARTIFACT_SENTENCE = 'When a child ends, the run keeps its report as an artifact of kind child_report, which artifact_list shows and attach_artifacts hands on; ask a child for its findings in its report, and ask it to publish an artifact only where its entry says it publishes artifacts.';

const delegateSchema = z.object({
  persona: z.string().min(1),
  task_name: z.string().min(1),
  task: z.string().min(1),
  depends_on: z.array(z.string()).default([]),
  inherited_context: z.array(z.string()).default([]),
  category: z.enum(['quick', 'deep', 'planning', 'research']).optional(),
  /** REQ-TOOLS-152 as PD-ORCH-005 clause 22 rules it: the task_id of your own child that has ended, to follow it up with `task`. */
  session_id: z.string().optional(),
  run_in_background: z.boolean().default(true),
  attach_artifacts: z.array(z.string()).default([]),
  suppress_auto_context: z.boolean().default(false),
  /**
   * PD-TOOLS-006: path patterns, relative to the workspace root in the glob tool's dialect, the child claims while it runs.
   * Revision 9 (OQ-257) gives the field the description the offered schema carries (`WRITE_SCOPE_FIELD_SENTENCE`).
   */
  write_scope: z.array(z.string()).default([]).describe(WRITE_SCOPE_FIELD_SENTENCE),
  /** PD-ORCH-004: the task_id of your own child whose report offered a continuation; the new child is recorded as continuing it. */
  continuation_of: z.string().optional(),
  /** PD-TOOLS-006 revision 6 (OQ-220): the id of the item of your own todo list this delegation serves. */
  todo_item: z.string().optional(),
});

/** REQ-TOOLS-153: `Task '<canonical>': <status> — <message>` then `task_id: <id>` wherever one was issued. */
export function renderDelegateObservation(canonical: string, status: string, message: string, taskId: string | null): string {
  return `Task '${canonical}': ${status} — ${message}${taskId ? `\ntask_id: ${taskId}` : ''}`;
}

/**
 * PD-TOOLS-006 revision 4 (OQ-216, ruled 2026-10-07 under R-072): the personas one calling agent can delegate to, each with
 * the native tools a child of that agent would be granted after REQ-TOOLS-006's controls — the run host resolves them with
 * the very function the child's own port applies — and each alias whose target exists, with that target.
 */
export interface DelegateCatalogue {
  readonly personas: readonly { readonly name: string; readonly tools: readonly string[] }[];
  readonly aliases: readonly { readonly alias: string; readonly target: string }[];
  /** OQ-229: the caller's `delegates_to` when it names any persona and so narrowed the personas above; absent narrows nothing. */
  readonly narrowedBy?: readonly string[] | undefined;
}

const FACET_WORDS: readonly (readonly [Facet, string])[] = [
  ['readsWorkspaceFiles', 'reads workspace files'],
  ['writesWorkspaceFiles', 'writes workspace files'],
  ['runsCommands', 'runs commands'],
];

/**
 * PD-TOOLS-006 revision 4: what a grant lets its holder do, as the REQ-TOOLS-001 facets its tools declare (`grantsOn`: a
 * name outside the registry declares nothing, so only the product's own tools are counted).
 */
export function grantFacets(tools: readonly string[]): readonly string[] {
  return FACET_WORDS.filter(([facet]) => tools.some((t) => grantsOn(t, facet))).map(([, words]) => words);
}

/**
 * `PD-TOOLS-006` revision 10 (OQ-334): the catalogue's fourth computed word, stated on an entry whose child's resolved grant holds
 * `artifact_write` — which `resolveAgentGrant` hands over only where the run holds a store and the persona's own
 * `can_publish_artifacts` is true (OQ-212), so under the defaults no entry carries it.
 */
export const PUBLISHES_ARTIFACTS = 'publishes artifacts';

/** An entry's words: REQ-TOOLS-001's facets (`grantFacets`), then "publishes artifacts" where the grant holds `artifact_write`. */
export function catalogueWords(tools: readonly string[]): readonly string[] {
  return [...grantFacets(tools), ...(tools.includes('artifact_write') ? [PUBLISHES_ARTIFACTS] : [])];
}

/**
 * PD-TOOLS-006 revision 4: the catalogue as `delegate`'s description states it — every persona with its facets, a persona
 * declaring none said to, the aliases, and the instruction to ask a persona only for work its tools allow.
 *
 * The reason the description carries it, kept beside the repair: until 2026-10-07 it named the built-in personas only, the
 * same list for every caller, and in both duress live runs of 2026-10-06 the coordinator briefed `docs-writer` children,
 * which hold no `terminal`, to run the tests themselves (findings L4 and N3).
 */
/*
 * PD-TOOLS-006 revision 8 (OQ-250): the closing instruction also forbids a brief offering a command or tool the persona's entry
 * does not show. It read "Ask a persona only for work its tools allow: …" until then, and in the duress live run at a68f121 a
 * brief still offered `node --test` to a docs-writer (call 114), which then called `run_command` (call 164).
 */
export function renderDelegateCatalogue(catalogue: DelegateCatalogue): string {
  const personas = catalogue.personas.map((p) => {
    // PD-TOOLS-006 revision 10 (OQ-334): "publishes artifacts" joins the facets where the grant holds `artifact_write`.
    const words = catalogueWords(p.tools);
    return `${p.name} (${words.length > 0 ? words.join(', ') : 'none of these: it neither reads nor writes workspace files nor runs commands'})`;
  });
  const aliases = catalogue.aliases.length > 0 ? ` Aliases: ${catalogue.aliases.map((a) => `${a.alias} (${a.target})`).join(', ')}.` : '';
  // OQ-229 (R-072): a caller whose `delegates_to` narrowed the list is told so, and told when it leaves no persona at all, so a
  // routing table naming another role is not read as an offer (each such delegation is refused).
  const narrowed = catalogue.narrowedBy === undefined ? '' : catalogue.personas.length > 0
    ? ` Your delegates_to (${catalogue.narrowedBy.join(', ')}) narrows this list: a delegation to any other persona is refused.`
    : ` Your delegates_to (${catalogue.narrowedBy.join(', ')}) leaves you no persona to delegate to: every delegation is refused.`;
  if (catalogue.personas.length === 0) return `You can delegate to no persona.${narrowed}`;
  return `The personas you can delegate to, each with what the product's own tools a child of yours would be granted let it do (tool-server and plugin tools are not described): ${personas.join('; ')}.${aliases}${narrowed} Ask a persona only for work its tools allow, and never write in a brief that a command or tool its entry does not show is available to it: a persona that does not run commands cannot run tests, builds or scripts, and one that does not write workspace files cannot change a file. Where a persona that runs no commands needs command output, delegate the command to a persona that runs commands and hand its result on with depends_on or inherited_context.`;
}

/**
 * PD-TOOLS-006 revision 6 (OQ-220, ruled 2026-10-07 under R-072): what `todo_item` is and when the run refuses without it. A
 * model cannot name an id its own step creates, so the sentence tells it to write the list first and delegate in the next step.
 */
export const TODO_ITEM_SENTENCE = 'Give todo_item: the id of the item of your todo list this delegation serves, as the todo tool\'s last result shows it. Once you keep a todo list, every delegation to a persona that writes workspace files names an open item, and no two such delegations hold one item at once. Write the list in one step and delegate in the next: an item\'s id exists only once the todo call has returned.';

/**
 * PD-TOOLS-006 revision 7 (OQ-249, ruled 2026-10-07 under R-072): the sentence that tells the caller an admitted delegation marks
 * the PENDING item it serves IN_PROGRESS, so the items it will delegate are left PENDING in its list.
 */
export const TODO_ITEM_MARK_SENTENCE = 'A delegation the run admits marks the PENDING item it serves IN_PROGRESS in your list, so leave the items you will delegate PENDING and keep IN_PROGRESS for the item you work on yourself.';

/**
 * PD-TOOLS-006 revision 7: what the caller's tool port does with an admitted delegation's item (`DelegationPort`'s accepted
 * `todoItem`: named, inherited through `continuation_of`, or kept on a `session_id` follow-up). `markItem` marks it in the
 * port's own plan when it is PENDING and returns the observation's addition — the sentence and the Todo state — or null when
 * it marked nothing. It runs once the call is admitted and before a `run_in_background: false` wait, so the plan reads the
 * item active while the child runs.
 */
export interface DelegateToolOptions {
  readonly markItem?: ((item: string) => { readonly sentence: string; readonly state: string } | null) | undefined;
  /**
   * `PD-TOOLS-006` revision 10 (OQ-334): whether the caller's run holds an artifact store (REQ-TOOLS-004's `artifactStore`
   * prerequisite, which `resolveAgentGrant` reads); only then does the description carry `REPORT_ARTIFACT_SENTENCE`.
   */
  readonly artifactStore?: boolean | undefined;
}

export function delegateTool(port: DelegationPort, parentId: string, catalogue: DelegateCatalogue, opts: DelegateToolOptions = {}): ToolExecutor<z.infer<typeof delegateSchema>> {
  return {
    name: 'delegate',
    // OQ-114 as ruled (R-071, PD-ORCH-004 revision 5): `continuation_of`'s sentence says a continuation starts with no memory.
    // PD-TOOLS-006 revision 4 (OQ-216): the persona list is the caller's catalogue with each persona's facets; the sentences
    // after it are unchanged. Revision 10 (OQ-334): the report-artifact sentence follows the hand-off sentence where a store is.
    description: `Delegate a task to a specialist persona. ${renderDelegateCatalogue(catalogue)} Write the task with the sections TASK, EXPECTED OUTCOME, MUST DO, MUST NOT DO, CONTEXT. Returns at once with a task_id; the child runs in the background unless run_in_background is false. ${WRITE_SCOPE_SENTENCE} ${HAND_OFF_SENTENCE}${opts.artifactStore === true ? ` ${REPORT_ARTIFACT_SENTENCE}` : ''} When a child's report makes a continuation offer, give continuation_of: that child\'s task_id, to delegate the remaining work as its continuation. A continuation starts with no memory of the child it continues: write its task as a complete brief of what was asked, what that child did and found, and what remains. To ask a child of yours that has ended something more, give session_id: its task_id — it resumes its own conversation with task as its next message and reports again; a child cut off by its time limit is continued with continuation_of instead. ${TODO_ITEM_SENTENCE} ${TODO_ITEM_MARK_SENTENCE}`,
    schema: delegateSchema,
    label: (a) => `delegate ${a.persona}: ${a.task_name}`,
    execute: async (a) => {
      const r = await port.delegate(parentId, { persona: a.persona, taskName: a.task_name, task: a.task, dependsOn: a.depends_on, inheritedContext: a.inherited_context, category: a.category ?? '', runInBackground: a.run_in_background, attachArtifacts: a.attach_artifacts, writeScope: a.write_scope, ...(a.continuation_of === undefined ? {} : { continuationOf: a.continuation_of }), ...(a.suppress_auto_context ? { suppressAutoContext: true } : {}), ...(a.session_id === undefined || a.session_id === '' ? {} : { sessionId: a.session_id }), ...(a.todo_item === undefined || a.todo_item.trim() === '' ? {} : { todoItem: a.todo_item.trim() }) });
      if (r.status === 'rejected') return errorObservation(renderDelegateObservation(r.canonicalName, 'rejected', r.message, null));
      // REQ-LIBRARY-098 (Part Y): the attachments are injected as the child's `PRIOR AGENT CONTEXT (FULL)` block; what the
      // child will be given of them is reported HERE, to the caller, rather than only inside the child's own block
      // (PD-TOOLS-006 revision 5: the count given, the ids left out for size, the unresolved and the unreadable). The
      // placeholder this replaced said "the artifact store is not built yet"; it is, and the falsified line is gone from
      // the code with its reason kept in this comment.
      // PD-TOOLS-006 revision 9 (OQ-256): each hand-off answer cut under the budget is named beside the attachment warning.
      const warnings = [...(r.attachments ? attachmentWarnings(r.attachments) : []), ...(r.handOff ? handOffWarnings(r.handOff) : [])];
      // PD-TOOLS-006 revision 7: the admitted delegation's PENDING item is marked IN_PROGRESS now, before any wait below.
      const marked = r.todoItem !== undefined && opts.markItem ? opts.markItem(r.todoItem) : null;
      let text = renderDelegateObservation(r.canonicalName, r.status, [r.message, ...warnings, ...(marked ? [marked.sentence] : [])].join(' '), r.taskId);
      if (marked) text += `\n\n${marked.state}`;
      if (!a.run_in_background) {
        // REQ-TOOLS-153: the same mechanism as wait_for_tasks, over exactly this one task.
        const w = await port.waitForTasks(parentId, [r.taskId], { steerable: true });
        // PD-ORCH-005: a wait cut short by the run coming to rest still delegated — the child exists and is paused with
        // the run — so the call reports the task id and the interrupted wait, and is NOT marked interrupted: an agent told
        // "not re-run" would delegate the same work twice.
        text += `\n\n${'refused' in w ? w.refused : 'interrupted' in w ? w.interrupted : w.text}`;
      }
      return observation(text);
    },
  };
}

const outputSchema = z.object({ task_id: z.string().min(1), detail_level: z.enum(['summary', 'verbatim']).default('summary') });

export function backgroundOutputTool(port: DelegationPort, parentId: string): ToolExecutor<z.infer<typeof outputSchema>> {
  return {
    name: 'background_output',
    description: "Retrieve a completed child task's report by task_id (your own children only). detail_level 'summary' or 'verbatim'.",
    schema: outputSchema,
    label: (a) => `background_output ${a.task_id}`,
    execute: async (a) => {
      const r = port.backgroundOutput(parentId, a.task_id, a.detail_level);
      if (r.status === 'not_found') return errorObservation(`Task ${a.task_id} was not found among your children.`);
      if (r.status === 'still_running') return observation(`Task ${a.task_id} is still running (state: ${r.state}).`);
      return observation(r.text);
    },
  };
}

const waitSchema = z.object({ task_ids: z.array(z.string()).default([]) });

export function waitForTasksTool(port: DelegationPort, parentId: string): ToolExecutor<z.infer<typeof waitSchema>> {
  return {
    name: 'wait_for_tasks',
    description: 'Wait until the named child tasks (or, with an empty list, all of your active background children) reach a terminal state; returns their reports. Only your direct children; never your own task.',
    schema: waitSchema,
    // The gate labels the call as sent, before the schema's default fills `task_ids` (gate.ts, `argsForGate`): `{}` is the
    // documented "all" form and must label as such, never throw.
    label: (a) => `wait_for_tasks ${Array.isArray(a.task_ids) ? a.task_ids.join(', ') || '(all)' : '(all)'}`,
    execute: async (a) => {
      const r = await port.waitForTasks(parentId, a.task_ids, { steerable: true });
      if ('refused' in r) return errorObservation(r.refused);
      // PD-ORCH-005: the run came to rest while this call waited; the wait is interrupted and never re-run.
      if ('interrupted' in r) return errorObservation(r.interrupted, { failureKind: INTERRUPTED_FAILURE_KIND });
      return observation(r.text);
    },
  };
}
