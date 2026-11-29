## A lead root's delegation naming its own todo item is refused as if it kept no list

## Outcome — repaired 2026-11-29

Admission reads the root's own plan under every strategy (`todoPlanFor`, `packages/engine/src/run/run.ts`), so an id of a
`lead` root's list is admitted and stored, and (a), (b) and (c) bind that list as they bind the coordinator's. (d) stays
the coordinator's alone: `listWritten` still comes from `workItemTask()`, which is null for a root that does not coordinate,
so a `lead` root's unnamed implementation delegation is admitted after its list as before. The gating of the task by the
coordinator's plan (REQ-ORCH-029, REQ-ORCH-075: excusal, re-queue, the open-item line) still reads `coordinatorPlan()` and
is unchanged. Pinned by the four cases of "under lead, the root's own list is the plan its delegations are admitted against"
in `packages/engine/src/children/children.e2e-01.test.ts`, three of them red before the repair with the field run's exact
refusal.

## The defect

Under `lead` (PD-ORCH-019), whether configured or chosen by `intelligent` (PD-ORCH-020), the root does not coordinate
(`this.coordinates` is false). It still keeps a todo list with the `todo` tool and names that list's ids in
`delegate`'s `todo_item`. Admission read the caller's plan through `todoPlanFor`, whose root branch returned
`coordinatorPlan()`, and `coordinatorPlan()` is null for a root that does not coordinate. So `admitTodoItem` saw no plan
and refused every named id with "todo_item '<id>' names no item of your todo list. You keep no todo list with items yet:
write one with the todo tool first, and name an id its result shows." That sentence is false: the list was in the result
the model had just read. The model believed it, rewrote its list (minting new ids), named a new id, was refused again,
and got through only by dropping `todo_item`.

Found by the owner's ds41 field test (`~/Development/rotaris-field-test`, 2026-11-27): 5 of 11 runs under `intelligent`,
which chose `lead` in all 11, paid 3 or 4 refused delegations each (data-sales-report, perf-search, refactor-inventory,
cli-csvstat twice); the application log's `a delegation to verifier was refused for its todo item (REQ-ORCH-028)` stood
nine times across them.

## Specs

- PD-TOOLS-006 revision 6 (REQ-ORCH-028): (a) refuses "an id the caller's plan does not hold". The id was the caller's
  plan's; the run read another plan, the coordinator's, which a non-coordinating root has none of.
- PD-ORCH-019 governs the `lead` root's conduct and does not withdraw its plan from admission; the coordinator-only
  obligations (REQ-ORCH-029's list-before-the-second-work-item, OQ-213's (d)) are the ones it relaxes, and they stay relaxed.

## Relevant files

- `packages/engine/src/run/run.ts` — `todoPlanFor` (the repair) and `coordinatorPlan()`, which keeps answering the gating
  question alone.
- `packages/engine/src/children/todo-item.ts` — `admitTodoItem`, the refusal and its "no list" sentence, now said only
  when the root's own list is empty.
- `packages/engine/src/children/orchestration.ts` — `admitTodoItem` and `openServedItemsOf`, both of which read the plan
  through `todoPlanFor`; the second now also names a lead root's served items in a wait's message.
- `packages/engine/src/children/children.e2e-01.test.ts` — the four cases.
