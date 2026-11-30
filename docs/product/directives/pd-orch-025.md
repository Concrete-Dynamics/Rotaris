[Product directives](../directives.md) › PD-ORCH-025

<a id="pd-orch-025"></a>

### PD-ORCH-025 — the shipped delegation strategy is `intelligent`

The value `rotaris.delegation_strategy` takes when the workspace document states none SHALL be `intelligent`, where it
has been `orchestrator`. This directive's case is **a workspace that states no strategy at all** — one that has never
opened the strategy control and whose file carries no `rotaris:` stanza. A workspace whose document states a strategy,
whatever it states, is untouched: `orchestrator`, `swarm`, `single`, `lead` and `intelligent` all keep governing exactly
as they did, and the layered-config semantics this key already had are unchanged.

1. **The default.** The separate parse of `rotaris.delegation_strategy` SHALL yield `intelligent` where the file is
   absent, where the `rotaris` section is absent or is not a mapping, and where the value is present but names no
   strategy the vocabulary holds. The last of those is the one worth stating: a file carrying
   `delegation_strategy: chaos` falls back to the default as it always did, and now falls back to `intelligent` rather
   than to `orchestrator`.
2. **A fresh workspace therefore chooses each run's strategy.** Every clause of [`PD-ORCH-020`](pd-orch-020.md#pd-orch-020)
   binds such a run: as it starts, and before any intent classification, the small model is asked once which of `single`,
   `lead` and `orchestrator` the run takes, giving it the run's request alone; `swarm` is never chosen; a choice that
   cannot be made leaves the run on `lead`; and the run writes its `Strategy chosen:` row and its timeline entry.
3. **The surfaces still offer the choice.** The settings selector and the composer's strategy chip keep offering all five
   values in their fixed order (`PD-ORCH-019` clause 10, `PD-ORCH-020` clause 8), and a user who picks one still writes
   it to the file, at which point that value governs in place of this default. Nothing about those surfaces moves.
4. **The cost is one request before a run starts.** A workspace that states no strategy now pays the small-model choice
   of `PD-ORCH-020` clause 1 — up to its 12-second bound, and on top of the classification a `single` or `orchestrator`
   choice then makes — where `orchestrator` paid nothing up front. Where no small model is configured, clause 4 of that
   directive leaves the run on `lead` and the cost is the failed call alone. A user who wants the old behaviour writes
   `rotaris.delegation_strategy: orchestrator` into their file and pays nothing.

**Why, and what it costs.** The owner asked that `intelligent` be the default: the whole point of the strategy is that a
user should not have to pick one per request, and a default that makes them pick — `orchestrator`, which coordinates
every task however small — makes the feature opt-in for exactly the people it was built for. `PD-ORCH-020` was built and
measured for this reading: 14 sample requests of 14 routed as its criteria intend, and a live run where a question chose
`single` and a small feature chose `lead`. The cost, stated plainly, is that **a run's strategy is no longer predictable
from the configuration file**: two runs of one session can take different strategies, and a user reading their own
`agents.yaml` sees no strategy at all. `PD-ORCH-020` clause 6 is what makes that legible after the fact — the row and the
timeline entry carry the choice and its reason — and this directive's clause 3 is what keeps it overridable. Note also
what this does **not** change: `orchestrator` remains the default *persona* name (`default_persona`, REQ-CONFIG-063) and
the coordinator's role name (REQ-ORCH-028). The word denotes two different things in this product and only the strategy
one moves here.

> **Extends:** REQ-CONFIG-040

*Raised by the owner, 2026-11-30; logged as [R-140](../requests.md#r-140).*
