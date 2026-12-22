## composer-proof is red on main because its pending stop relied on a model call made after the stop
Section 4b of `composer-proof` presses Stop run and expects the run state to read "Cancelling…" at 7.5 s. It reads
nothing, because the run is already "Paused": `after the press the run-state label reads undefined, not "Cancelling…"`.
It fails on every pull request whose plan names the suite, and so blocks each of them.

Measured 2026-12-22 on Linux under Xvfb, one build per commit:

| Commit | Stop pressed | What followed |
|---|---|---|
| `be12dbb59` (green) | before the first orchestrator call | the call was still made, ran its 20 s, and the stop stayed pending meanwhile |
| `fc405fe8a`, `23ab74525`, `f21e31947` (red) | before the first orchestrator call | no call was made; the run rested about half a second later or sooner |
| `be12dbb59`, and `f21e31947` with the Settings branch | inside the orchestrator call (`@6000` in place of `@~6000`) | the run rested within 0.2 s |

So the green result did not show what the section's comment says, that a call in flight is let finish. It showed a model
call being made after a stop had been accepted. `fc405fe8a` closed that: `stopsHere` in `runTurn` now also reads the
abort signal and the interruption. The product's behavior is the better one; the proof has lost the window it needs.
Pressing later does not bring it back, as the third row shows.

## Outcome: repaired 2026-12-22
The section holds the stop with a 20 s `pre_tool` hook instead of a model call. The gate waits for a hook that has begun,
so the stop stays pending until it ends. The proof now also asserts that the press fell between the hook's own start and
end stamps, and that the run made exactly one orchestrator model call, so a call made after a stop turns it red.
Measured on Linux under Xvfb: green in two runs of two, and red ("Run active" in place of "Cancelling…") with the
`cancelSaved` hold removed from `Run.stopAccepted`. Not run on Windows.

## Specs
REQ-SESSION-186 and OQ-165 (the pending stop keeps "Cancelling…" and offers "Force stop") had no working built-app
evidence while the section was red. No requirement is known to be broken by the product.

## Relevant files
- `apps/desktop/scripts/composer-proof.mjs`: section 4b, the `stop-run` launch and its expectations.
- `packages/engine/src/run/turn.ts`: `stopsHere`, changed by `fc405fe8a`.
- `packages/engine/src/run/run.ts`: the stop's `onRequested` handler, which aborts the run's signal at the first request.
