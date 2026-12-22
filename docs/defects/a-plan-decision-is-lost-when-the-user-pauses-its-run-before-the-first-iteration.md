## A plan decision is lost when the user pauses or stops its run before it is carried out

Approve and revise at the plan gate launch a run whose payload alone holds the decision: the approved plan with the user's
edit, or the plan and the changes stated. A user's pause or stop accepted before an agent holds that payload leaves nothing for
the continue to resume, and the Continue action builds a payload without the decision. An approved run then does the work
without the plan it was approved for, and a revised one plans again without the changes asked for.

Reproduced on `7fe585db1` with a scripted model on 2026-12-22: a plan edited at the gate, `planDecision`, then a pause (approve) or
a stop (revise) while the pre-flight is out, then `continueSession(sid, 'continue')`. The next request holds neither the edit nor
the changes.

The same loss at a run's limit was repaired with `PD-ORCH-027`: `decisionHeldAtLimit` hands the decision on, read from the
store. It is held to a limit's rest, so a user's pause and a stop still lose it.

## Specs

`REQ-ORCH-154`: the edited text is the plan the run carries out, and a revise hands the stated changes to the next cycle.

## Relevant files

- `packages/engine/src/sessions.ts`: `continueSessionHeld` and `promptHeld` ask `decisionHeldAtLimit`; its first check,
  `restsAtRunLimit`, is what leaves the other rests out.
- `packages/engine/src/session-writer.ts`: `resolvePlanGate` keeps the changes and the iteration count a repair needs.
