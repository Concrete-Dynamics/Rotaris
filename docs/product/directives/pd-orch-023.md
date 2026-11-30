[Product directives](../directives.md) › PD-ORCH-023

<a id="pd-orch-023"></a>

### PD-ORCH-023 — a session goal: `/goal` sets it, the entry role is held to it, and a check sends the role back while it is unmet

A session MAY hold one **goal**: an objective the person states once, which stays in force across every request of the
session until they change or clear it.

1. **What it is.** One text of at most 2,000 characters once trimmed, held by the session and never written to a
   configuration scope. A text that is empty or over the bound is refused where it is given and never cut. A session
   holds no goal until one is set.
2. **`/goal`.** The slash catalogue holds a built-in `goal`, described "Set, show or clear the session goal", listed after
   the commands REQ-CHAT-029 to REQ-CHAT-033 and REQ-CHAT-159 fix and never displaced by a mirrored palette entry. It is
   offered in every run state. `/goal <objective>` sets the goal, replacing the one held, and reports "Goal set:
   <objective>". `/goal` alone reports "Goal: <objective>", and fails with "No goal is set. Usage: /goal <objective>" where
   none is set. `/goal clear`, the whole argument in any case, clears the goal and reports "Goal cleared.", and fails
   with the same sentence where none is set.
3. **When it takes effect.** A goal set, replaced or cleared while a run is live governs the next entry role that run
   builds and the next goal check it asks; nothing is captured at the run's start. A goal set while the composer follows
   no session is held for the session the next prompt starts and becomes that session's own.
4. **The entry role is told.** While the session holds a goal, the instructions of every entry role built for it, in
   every strategy and in a plan cycle, MUST end with a goal layer after the always-active context units: the goal
   itself, that it stands across requests, and that it is the role's condition for finishing. Delegated agents are not
   given the layer; each works from the brief its parent writes.
5. **The goal check.** When an execution iteration's entry role has answered and the run has no other message for it
   (its answer is written and its own plan is closed or its corrections are spent), the run MUST ask the small model
   whether the goal is met, on the slot the intent classifier uses, with no tool, giving it the goal, the request and
   the answer as quotations. A verdict of met is written as a system row "Goal met: <reason>." and the answer stands.
6. **Unmet sends the role back.** A verdict of unmet MUST send the entry role back to work in its own conversation with
   the goal and what the check found missing, and a system row "Goal not met yet: <reason>. The agent keeps working (n
   of 3)." A role is sent back at most three times per execution; the answer after the third is checked once more, and
   where it is still unmet a system row says the role is not sent back again and the run ends as it would have. The
   answer an iteration reports is the one the role concluded with. Every check writes one `goal_checked` timeline entry
   naming the iteration, the verdict, the reason and whether the run goes on.
7. **A check never holds a run open.** No small model configured, a call that fails, times out (20 s) or is cancelled by
   a stop, and an answer that carries no verdict are all undecided: the answer stands, a warning says why, and no row is
   written. A run that is stopping, pausing or coming to rest asks no check and sends no role back. A session with no
   goal is checked never.
8. **The inbound surface.** `rotaris_start_run` MUST accept an optional `goal` beside its prompt, under clause 1's bound,
   which becomes the started session's goal exactly as clause 3's held goal does. It is no authority field: it sets no
   sandbox, permission, workspace or run type.

**Why, and what it costs.** The owner asked for a `/goal` command and, asked whether the run should also keep going
until a check judges the goal met, chose "Add an automatic goal check too" ([R-136](../requests.md#r-136)). A request
says what to do next; a goal says when the work is done, and before the directive that condition lived only in the
person's head, so a role that answered "two of three tests pass" ended its run. The layer alone would leave the
judgement to the role that wants to finish, so a second, small model judges the answer. The cost is one small-model call
per answered iteration of a session that holds a goal, and up to three more turns of the entry role per iteration; both
are bounded, and neither is paid by a session with no goal. The limit is fixed at three and is not yet a setting. The
check reads the role's answer and not the workspace, so an answer that claims more than was done is taken at its word.

**First execution, 2026-11-29.** Built as stated: `sessions.goal` (store v39), the `setGoal` control,
`packages/engine/src/run/goal.ts` (the port and the texts), `packages/engine/src/intent/goal-check.ts` (the check),
`Run.turn`'s follow-up after the plan correction, `packages/ui/src/slash/catalogue.ts` (`goalCommand`) and the inbound
start's `goal`. `IterationChildren.runWithChildren`'s follow-up may now answer with a promise. Measured with the scripted
model in unit tests: the layer ends the entry role's system prompt and is absent without a goal; an unmet verdict sends
the root back in the conversation its answer left and a met one lets the answer stand; the limit holds at three with a
fourth check; an undecided or raising check leaves the answer standing; a goal cleared during the run is not checked
again. Not measured: the built application, a real small model's verdicts, and the token cost of a goal against the
turns it saves.

> **Extends:** REQ-CHAT-028, REQ-WORKSPACE-060, REQ-ORCH-078, REQ-MCP-123
