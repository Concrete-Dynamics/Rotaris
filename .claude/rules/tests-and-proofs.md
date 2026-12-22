---
paths:
  - "**/*.test.ts"
  - "**/*.test-support.ts"
  - "apps/desktop/scripts/**/*.mjs"
---

# Tests, and the evidence beside them

Unit tests sit **beside the unit they cover** (`<unit>.test.ts`), run on Node with scripted model clients, and are
collected by `vitest.config.ts` — `*.test.ts` only, so a `.tsx` suffix collects nothing. The narrowest verification is
`pnpm vitest run <path>`. A module only tests reach is named `<unit>.test-support.ts`, and no product module imports it
(`tools/test-support-naming/test-support-naming.test.ts`, every package under `packages/` and `apps/desktop`'s `src/` and
`scripts/`, where the name ends `.test-support.mjs` or `.cjs` for a script). Nothing one test stubs reaches the next:
`vitest.config.ts` restores spies, clears calls and undoes `vi.stubEnv` and `vi.stubGlobal` before each test.

- **The product's unit suites share their workers** (`vitest.config.ts`, project `shared`: `packages/` and `apps/desktop/src/`),
  so a module is evaluated once for many files. A file that calls `vi.mock`, `vi.doMock`, `vi.hoisted` or `vi.resetModules`
  is read from its source and isolated on its own; anything else a file changes (the environment, a global, a module's
  state) it puts back. A helper two test files use lives in a `*.test-support.ts` that registers no hook as it loads, never
  in a test file: imported from one, that file's tests come and go with the order of the files, and every run is green
  (`tools/vitest-config.test.ts` holds both).
- **CI's Windows shards are split by cost** (`tools/vitest-shards.ts`): a file well above a few seconds there gets a figure.
- **A property test is seeded and sits beside its unit** (`<unit>.property.test.ts`, `fast-check`, pinned): a fixed
  `seed` and `numRuns` written in the file, so every run meets the same cases and a printed counterexample replays from
  its `seed` and `path`; a shape a property holds out is named by a predicate citing the note that records it.
- **A few suites go red only under full-suite parallelism** — those driving a real PTY or child process. Re-run the file
  alone before believing a red from `pnpm test`.
- **Coverage is measured outside the local gate, and CI runs it in place of the gate's plain test stage**: each test once, in
  shards whose reports CI's `gate (pnpm check)` job merges before it applies the floor. The floor only rises —
  `pnpm test:coverage` fails below the four figures in `vitest.config.ts`, and a whole-suite run that measures more
  rewrites them, a rewrite committed with its change.
- **`pnpm check` is the gate**, green before a commit. With 8 cores and 14 GB free it runs lint beside the unit tests, then
  the real-process suites alone; on a smaller or busier host, or with `pnpm check --sequential`, one stage at a time.
  **`pnpm check:fast`** is a quick look before it and never its replacement: `tsc -b` incremental, `lint:records` and `lint:ui`, eslint on changed files, and changed and adjacent tests;
  its green licenses nothing a green `pnpm check` does. Never report green from a piped command (`cmd | tail` reports
  tail's status, and that has produced a false green here): redirect to a file and read the status.
- **A proof script is evidence, not a test of the harness.** It launches the *built* app against a scratch profile; a red
  is a product defect until the harness is shown wrong. Every suite a change touches is owed, since a moved seam breaks a
  neighbour: CI's `proofs (affected suites, linux-x86_64)` runs the plan's suites on the pull request's test merge, and
  a local run (`--smoke`, a scenario, `--plan`) is diagnosis, never that evidence (`docs/clean-room/agent-workflow.md`).
- **A first execution that found a defect or disproved a reason reports back into the record that decided it**, in
  place, the old reason kept beside the new, and appends a row to `docs/architecture/first-executions.md`; since
  2026-12-15 one that found nothing needs neither.
- **`pnpm live-run` is never automatic.** Ask before any metered run; `AGENTS.md` names the one endpoint with standing
  authorization.
- **A change that cites a requirement for the first time lowers the baseline** in the same commit:
  `pnpm req-coverage --write-baseline` rewrites `tools/requirement-coverage/baseline.json`, which `pnpm lint` holds.

The index of which proof covers what is `docs/proofs/README.md`, rendered from `tools/proof-registry/registry.mjs`
(`pnpm proofs:index` writes it; `pnpm lint` fails when it is stale). `pnpm preflight [proof-id …]` checks the machine
before a suite launches — Electron, the build's freshness, the code-intelligence bundle, `.proof/`'s writability,
exported `ROTARIS_*` variables, the display — and what each named proof's registry record needs; it launches nothing.
`pnpm evidence verify <dir>` re-hashes an evidence pack against its `evidence-manifest.json` (a live run writes one
as it finishes); `pnpm evidence write <dir>` writes one for any other evidence directory.
