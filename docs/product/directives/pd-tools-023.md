[Product directives](../directives.md) › PD-TOOLS-023

<a id="pd-tools-023"></a>

### PD-TOOLS-023 — the shipped permission mode is `autonomous`

The permission preset a run starts from when no configuration states one SHALL be `autonomous`, where REQ-TOOLS-046 fixes
`ask`. This directive's case is **a run whose requested mode comes from the shipped default and from nothing else**: a
persona pin, a session override and `runtime.permission_mode` in either scope all still govern exactly as they did, and a
run that has any of them behaves as it did before this directive existed. What changes is only which mode stands when
none of them is present.

1. **The default.** `resolvePreset`'s empty and absent case SHALL resolve to `autonomous`. An unrecognized configured
   name SHALL still resolve to `restricted` with a warning — a name a file carries is a name somebody wrote, and this
   directive does not make an unrecognized one more permissive.
2. **Nothing else about the vocabulary moves.** The three presets of REQ-TOOLS-041, the deletion each carries
   (REQ-TOOLS-042 to REQ-TOOLS-044), the strictest-first ordering of REQ-TOOLS-047, the resolution rule of REQ-TOOLS-046
   itself, and the downgrade of REQ-TOOLS-067 as `PD-TOOLS-002` already replaced it are unchanged. `ask` and `restricted`
   remain reachable by configuring them.
3. **The confirmation still guards the choice.** REQ-CHAT-009's and REQ-TOOLS-077's confirmation SHALL be raised where a
   user selects `autonomous` on a surface, exactly as it was. This directive changes the mode a *default* arrives at and
   never asks a user to confirm a mode they did not choose; a workspace whose file states `autonomous` is not
   re-confirmed on every launch, which is the behaviour those requirements already had.
4. **The mode a run records is what governs.** The run-start event, the audit record and the status strip SHALL carry
   `autonomous` for such a run, because it is the mode the run resolves under — the single-reading rule of
   REQ-SANDBOX-104 is untouched.
5. **`autonomous` as a default is not a workspace opting in to unattended work.** REQ-TRACE-474 requires a release to
   say nothing "where the workspace already opted in to unattended work", and the board's delivery service read that
   opt-in off the resolved mode. On `ask` the two coincided: only a user who chose the mode resolved to it. On this
   default they come apart, because a workspace that states nothing now resolves to `autonomous` too. **The opt-in SHALL
   be a file stating the mode, not a value the workspace resolves to.** A workspace whose configuration says nothing
   SHALL keep the board-run disclosure REQ-TRACE-472 requires of every launch, and its board runs SHALL take the
   permissive mode that disclosure grants rather than the workspace's resolved mode. This is the one place the shipped
   default is deliberately *not* read as a user's decision, and it is load-bearing: taking the default for an opt-in
   would suppress, on the strength of a value nobody wrote, a disclosure the user never saw.
   `apps/desktop/src/workspace-service/delivery.ts`'s `workspaceUnattended()` asks
   `statingFileOf('runtime.permission_mode', …)` for this reason, and two tests in `delivery.test.ts` hold the pair of
   cases apart.

**Why, and what it costs.** The owner asked for `autonomous` to be the standing default: a fresh installation of a
coding agent that stops at a prompt before it may write its first file is a product most people configure once and
should not have to. The first-launch setup already proposes `autonomous` to every user and says so in one sentence
(`PD-WORKSPACE-010` clause 5), so the shipped default was the last place still saying otherwise, and the two disagreed
for anyone who skipped the setup. **What is given up is the fail-safe.** REQ-TOOLS-046 chose `ask` so that an
unconfigured installation did the safe thing before the user had read anything; on this default, an unconfigured run
executes with the `autonomous` default (allow), held only by the five destructive deny rules, the path fence
(REQ-TOOLS-129) and the egress policy. Two things bound that honestly: the workspace file boundary is still enforced by
path-fence errors and never by a prompt (REQ-TOOLS-044), and OS confinement is unaffected — `runtime.sandbox_mode` still
ships `off` (REQ-SANDBOX-048), so this directive narrows no protection that was ever on. The owner knows the trade and
asked for it. REQ-SANDBOX-107's advisory names this figure in its own text — "because `ask` is the shipped default,
blocking would block every workspace that has not been configured" — so its reasoning is now partly spent; the behaviour
it fixes is unchanged and that sentence is left where it stands rather than rewritten, because it is the record of why
the advisory advises rather than blocks, and that reason still holds for a workspace that has since configured `ask`.

> **Narrows:** REQ-TOOLS-046, REQ-TOOLS-048, REQ-MONITOR-286

REQ-MONITOR-286 is named for the third figure only: its worked example shows permission mode "ask" as what a fresh
installation initialises that toggle from, and that figure is this directive's. The requirement's own rule is untouched
by it — a toggle holds no default of its own and follows the policy value it governs — and the note at that requirement
says so.

*Raised by the owner, 2026-11-30; logged as [R-139](../requests.md#r-139).*
