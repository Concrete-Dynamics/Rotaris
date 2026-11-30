## A shipped default had a second copy in every surface that could not import `@rotaris/config`

Three directives moved four shipped defaults on 2026-11-30 — `DEFAULT_PRESET` (`PD-TOOLS-023`),
`rotaris.delegation_strategy` (`PD-ORCH-025`), and `compressor.threshold_percentage`,
`runtime.max_iterations` and `runtime.child_timeout` (`PD-CONFIG-015`). The change that made them moved the
*definitions*, and the definitions were not the only copies.

`eslint.config.js`'s boundary matrix lets `packages/ui` and `apps/desktop/src/renderer` import `@rotaris/contracts`
and nothing above it, so neither may read `@rotaris/config`'s `RUNTIME_DEFAULTS`, `COMPRESSOR_DEFAULTS` or
`DELEGATION_STRATEGY_DEFAULT`. Every one of them therefore held a **fallback literal** for a figure the
configuration package owns, and four of those literals were left stating the old value:

- `packages/ui/src/WorkspaceView.tsx:810` — `compressionThresholdPercent = 60` and
  `delegationStrategy = 'orchestrator'`, the props' own defaults.
- `apps/desktop/src/renderer/main.tsx:358` and `:383` — `snapshot?.compressorThresholdPercentage ?? 60` and
  `snapshot?.delegationStrategy ?? 'orchestrator'`.
- `apps/desktop/src/renderer/windows.tsx:219` — the persona window's
  `snapshot?.compressorThresholdPercentage ?? 60`.
- `packages/ui/src/RowProof.tsx:312` — the rows proof's `compressionThresholdPercent={60}`.

Two more were prose rather than code, and equally wrong once the figure moved: `apps/desktop/scripts/live-run.mjs`
compared the duress launch's Per-agent timeout against a typed `1200`, and
`docs/proofs/live-run/05-what-it-does.md` told its reader the duress NOTE names "any value but the 1200 s default".
`live-run.mjs` would have called the product's own new default a raised limit and written a NOTE whose
`childTimeoutS` contradicted it. The harness half was repaired in the change itself
(`lib/runtime-key.mjs`'s `PRODUCT_CHILD_TIMEOUT_S`); the proof record's sentence was not.

**Repaired**, 2026-11-30, in the change that moved the defaults. Each figure now has one definition reachable from
every package that may read it, which is the arrangement `DEFAULT_PRESET` already had:

- `packages/contracts/src/delegation.ts` — `DEFAULT_DELEGATION_STRATEGY`, read by the loader
  (`packages/config/src/load.ts`'s `DELEGATION_STRATEGY_DEFAULT`, which is that value) and by both surfaces.
- `packages/contracts/src/config.ts` — `COMPRESSION_THRESHOLD_PERCENT_DEFAULT`, read by
  `packages/config/src/sections/compressor.ts`'s `COMPRESSOR_DEFAULTS` and by the three fallbacks.

`apps/desktop/scripts/lib/shipped-defaults.test.ts` holds each pair equal, so a future edit to a product default
fails where it is made rather than in a proof or, worse, in a surface nobody re-read.

## The general shape, which is the part worth keeping

**A default with two copies is a default that will disagree with itself, and the copies are exactly where the
boundary matrix makes them hard to see.** A figure a non-importing surface must draw needs its one definition in the
lowest package both sides reach — `contracts` here — rather than a literal beside each reader. Three of these four
were found by grep after the first change was believed complete; a fourth (`windows.tsx`) was found by one more
grep, and there is no reason to think a fifth could not exist in a surface nobody grepped.

## Specs

- `PD-CONFIG-015` clause 1 — `compressor.threshold_percentage` ships 85, "the single authoritative default that
  every surface, hint and document naming the auto-compression trigger names 85". A surface drawing 60 was that
  clause unmet.
- `PD-ORCH-025` clause 1 — the default `intelligent`, which the composer's chip fell back away from.
- `PD-TOOLS-023` clause 1 — `DEFAULT_PRESET`, whose single definition was already in `contracts` and was the
  precedent this repair generalised.

## Relevant files

- `packages/contracts/src/delegation.ts`, `packages/contracts/src/config.ts` — the two constants added.
- `packages/config/src/load.ts`, `packages/config/src/sections/compressor.ts` — the loaders, now reading them.
- `packages/ui/src/WorkspaceView.tsx`, `packages/ui/src/RowProof.tsx`,
  `apps/desktop/src/renderer/main.tsx`, `apps/desktop/src/renderer/windows.tsx` — the four fallbacks.
- `apps/desktop/scripts/lib/shipped-defaults.test.ts` — the pairs, held equal.
- `docs/proofs/live-run/05-what-it-does.md` — the duress NOTE's stated default.
