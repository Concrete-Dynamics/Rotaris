[Product directives](../directives.md) › PD-ORCH-028

<a id="pd-orch-028"></a>

### PD-ORCH-028 — a steering prompt ends the wait of the agent it is sent to, and a queued prompt does not

1. **Steer: now.** Once a steering prompt is accepted for an agent that is waiting on its own children, that wait MUST end
   at once, so that the agent's next step reads the prompt. This holds for every form REQ-TOOLS-156 names: a
   `wait_for_tasks` call, a `delegate` with `run_in_background: false`, and the wait between the agent's turns. Where a
   prompt is already pending when a wait would begin, the wait MUST NOT begin. An agent that is not waiting is not touched;
   it reads the prompt at its next step, as before.

2. **Nothing else ends with it.** The tasks waited for go on: none is cancelled, paused or marked as read. The call returns
   an ordinary result, not an error. It says that a steering prompt ended the wait, names the tasks that have not ended and
   those that ended without their report being delivered, and tells the agent to wait again if it still needs them. Every
   report reaches the agent afterwards as if there had been no wait. Where every task of the set has ended by the time the
   wait would return, it returns their reports as REQ-ORCH-063 has it.

3. **Only the agent addressed, and only its own wait.** The wait of a parent, a child or a sibling goes on. So does the wait
   of a workflow for an agent it started (PD-ORCH-019), whoever is steered: ending it would hand the script an answer the
   agent never gave.

4. **Queue: later.** A queued prompt ends no wait. It addresses the run and is read at the end of the iteration
   (REQ-MONITOR-138, REQ-CHAT-040, both unchanged). Where the composer offers both ways, it MUST say which of them wakes a
   waiting agent and which is sent after the iteration.

**As built.** `Run.steer` tells the run's children (`IterationChildren.steerArrived`), which ends the wait between turns
and every wait the agent asked for itself (`waitForTasks` with `steerable`, set by the two tools and left out by the
workflow). A stall evaluation still wakes an agent for a pending prompt (REQ-MONITOR-135), which covers a prompt that lands
in the instant between a turn's end and the wait. Tests: `children.e2e-01.test.ts`, `children.e2e-03.test.ts`,
`workflow.e2e.test.ts`, `delegation.test.ts` and `workflow.test.ts`, under this identifier.

**Why, and what it costs.** A coordinator that waits for its children could not be told anything until they had ended. On
2026-12-22 the owner's project lead sent 13 steering prompts to coordinators of four long sessions; five of them were read
only after 7 to 44 minutes, some after the work they were meant to change was done. The prompts sent to working agents took
0.2 minutes at the median. REQ-TOOLS-156 states the old behaviour faithfully ("nothing else ends it"), so this is a
directive and not an amendment. What it costs: a steered coordinator takes one more model step, and usually a second wait
call. A queued prompt stays the way to say something without interrupting.

> **Narrows:** REQ-TOOLS-156, REQ-ORCH-062
> **Extends:** REQ-MONITOR-135

*Raised by the owner, 2026-12-22; logged as [RQ-20261222-7W95RQ](../request-records/rq-20261222-7w95rq.md).*
