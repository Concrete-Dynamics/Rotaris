[Product directives](../directives.md) › PD-ORCH-026

<a id="pd-orch-026"></a>

### PD-ORCH-026 — archive finished children and allow unlimited successive delegations

A run MUST allow any cumulative number of children. No iteration, playbook or spending stop may
reject a delegation on the total already spawned. Existing files containing `runtime.max_children`
MUST continue to load and that key MUST have no effect. The slider and audit MUST omit it.
This removes only the total, leaving PD-ORCH-019's depth policy and PD-ORCH-021's adjustments
to simultaneous work and playbook tiers intact. Depth, active children, model slots, dependencies
and retry checks still apply.

Finished children MUST leave scheduling automatically. Their history MUST remain available for
reports, waits, dependencies, inherited context and follow-ups. A parent MUST still receive results
it has yet to observe. A follow-up returns that child to scheduling under its original identity.

**Why and cost.** A sequence of small jobs can exhaust a total even when only one runs at a time.
History grows with the run and cumulative provider usage can rise.

> **Narrows:** REQ-ORCH-024, REQ-ORCH-038, REQ-ORCH-046, REQ-CONFIG-112

*Raised by the owner, 2026-12-20, logged as [RQ-20261220-8NEWBE](../request-records/rq-20261220-8newbe.md).*
