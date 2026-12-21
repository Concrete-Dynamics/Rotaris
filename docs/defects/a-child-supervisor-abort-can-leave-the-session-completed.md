## A child supervisor abort can leave the session completed

A delegated child escalates with `abort`. Its issue is recorded and it fails, yet the orchestrator can answer
and the session ends `completed` with `tasks_complete`. Observed in the scripted ladder run on 2026-12-21
while reproducing a separate timeout counting defect: the first attempt timed out during classification,
the fallback escalated, and the orchestrator answered “finished”. Fixing when a redirect counts prevents
that premature escalation, not the loss of a child abort at session level.

## Specs

PD-ORCH-018 revision 2 clause 7 retains REQ-ORCH-106 for explicit `abort`: the run must end
with `agent_session_aborted`, not just fail the child.

## Relevant files

- `packages/engine/src/run/turn.ts`: returns the escalation with the failed turn.
- `packages/engine/src/children/orchestration.ts`: settles the failed child and builds its report.
- `packages/engine/src/run/run.ts`: the iteration and run decide the session's stop reason.
