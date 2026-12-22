[Product directives](../directives.md) › PD-ORCH-027

<a id="pd-orch-027"></a>

### PD-ORCH-027 — a run and a month can have a limit, and reaching it pauses the run

1. **The limits.** Settings SHALL hold four limits, each unset by default and none in force while unset:
   - **money per run** and **tokens per run**;
   - **money per calendar month**, in the machine's local time, over every project;
   - a **share of a provider's usage window**, in percent, for a provider that reports one.
   The composer lets the user set the two run limits for the next run or the running one; that choice is not written to Settings.
2. **What counts.** Every completed model request of the run counts, whichever agent or helper made it, at the figure
   [`PD-MONITOR-001`](pd-monitor-001.md#pd-monitor-001) prices it at. Input and output tokens both count. The product's own runs and helper calls count toward the
   month. A run that is paused and continued keeps its count; a new run starts at zero.
3. **No price.** A request with no figure counts toward no money limit, and no figure is invented for it. Where a money limit is set and
   the chosen model has no price, the place that shows the limit SHALL say that this model is not covered by it. Settings lets the user
   enter a model's two prices (REQ-CONFIG-088), and a price entered counts from then on.
4. **Currencies** are never converted or added. A money limit is one number, compared with each currency's sum on its own.
5. **At 80 percent** of a limit one notice says so, once per limit and run, or once per month for the month's.
6. **At 100 percent** the run SHALL pause as a user's pause does ([`PD-ORCH-018`](pd-orch-018.md#pd-orch-018) clause 7 takes the same path), children included. Requests in flight finish, so a sum can
   pass its limit by what they cost. A notice and a transcript row name the limit and the sum, and offer **Raise limit** and **Stop**.
7. **Raise limit** on a run's limit takes a new number for that run alone. On the month's it changes the setting. On a
   provider's share it lets that run go on past the share.
8. **While the month's limit is reached** every run that would spend money pauses, and a new one is refused at its start with
   the same offer. A run whose models have no price is not refused.
9. **The offer.** After the first run that ends with a known cost, while no limit is set, one notice names that cost and
   leads to the setting. It is shown once per user and never again.
10. **Not the money slider.** [`PD-ORCH-021`](pd-orch-021.md#pd-orch-021) stands as written: the slider states and enforces no sum, and moves no limit.
11. **Outside callers** can neither set nor raise a limit (REQ-MCP-123). Their runs are held to them.

**Why, and what it costs.** The product showed what a run cost and could not stop one. The owner chose a run and a month
over a session or a day, the pause over ending the run or a cheaper model, and all three answers for models with no price:
an own price, the provider's quota and a token limit. What it costs: an unattended run stands still at its limit until
someone answers; four numbers instead of one; and money spent before the first limit is set is not protected.

**Built in part, 2026-12-22: a run's two limits, with no surface.** The two settings, the choice for one run (`setRunLimits`, and
`runLimits` on a start), the count, the 80 percent notice, and the pause with its notice and row (store v41). The pause writes
one `run_limit_reached` timeline entry with the limits and the sums. At a limit the plan gate refuses approve and revise and keeps
the plan and its edit. Not built: the month's limit, the provider's share, clause 3's sentence where the limit is shown, clause 6's two actions, clause 9's offer,
and Settings and the composer.

> **New:** no live requirement limits what a run may spend.

*Raised by the owner, 2026-12-22; logged as [RQ-20261221-ZWDFME](../request-records/rq-20261221-zwdfme.md).*
