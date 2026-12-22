[Product directives](../directives.md) › PD-MONITOR-012

<a id="pd-monitor-012"></a>

### PD-MONITOR-012 — the Overview shows spending over time, and the cloud balance stands in it

1. **The section.** The Overview's right column SHALL carry a section headed "Spending" where the cloud-credit tile stood. It
   shows this calendar month's cost and, where one is set, the month's limit ([`PD-ORCH-027`](pd-orch-027.md#pd-orch-027)); the cost of each day of the
   month as bars; and the sessions of the month that cost most, at most five, each opening its session.
2. **All projects.** The figures cover every project on this machine, as the month's limit does. A session of another
   project names its project.
3. **What the figures say.** They carry PD-MONITOR-001's qualifiers. Where some requests had no price, the section says so and gives
   their tokens. Two currencies are two figures. Every bar's day and value can be read without the pointer and without colour.
4. **The ledger.** The product SHALL keep, in the user's machine-local application data, the cost and tokens per day,
   project, session, model and role, for 13 months. It holds no prompt and no path beyond the project's. Deleting a session
   keeps its sums and drops its name. A ledger that cannot be read or written never stops a run: the section says that the
   figures are incomplete, and the month's limit counts what the ledger holds.
5. **Since when.** The ledger starts with the first launch that has it. Until a full month is recorded, the section names
   the day it starts.
6. **The cloud balance.** While the user is signed in to Rotaris Cloud, the section carries the credit rendering of
   REQ-PROVIDER-120 whole, with its tag, detail and controls, below the month. Signed out, no credit is drawn; signing in
   is offered where every provider's sign-in is, in Settings.
7. **Outside callers** cannot read the ledger (REQ-MCP-123).

**Why, and what it costs.** A month's limit needs a month's figure, and the tile it replaces showed a dash to everyone not
signed in to Rotaris Cloud. What it costs: a dense view gains a chart, and a signed-out user no longer meets the cloud
sign-in on the Overview.

**Recorded, not built.**

> **Narrows:** REQ-MONITOR-173, REQ-PROVIDER-120

Its case on REQ-MONITOR-173 is what stands at the cloud-credit tile's place. [`PD-MONITOR-009`](pd-monitor-009.md#pd-monitor-009)'s is the graph above it and
[`PD-MONITOR-010`](pd-monitor-010.md#pd-monitor-010)'s the drawn form of a section; both stand. Its case on REQ-PROVIDER-120 is the signed-out rendering and the
place of the other four.

*Raised by the owner, 2026-12-22; logged as [RQ-20261221-ZWDFME](../request-records/rq-20261221-zwdfme.md).*
