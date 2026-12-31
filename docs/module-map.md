# Module map — which package owns a thing, and the file to open first

The shallowest of this repository's maps, and the one to read first when the question is *where*.
It holds paths, entry files and test globs, and nothing that would go stale faster than those.

| The question | The document that answers it |
|---|---|
| Where does this live? What do I open first? | **this file** |
| Which packages may import which, and why | [`architecture/views/01-component-view.md`](architecture/views/01-component-view.md) — the allowed-edge matrix is the lint rule verbatim |
| Which files, in what order, to add a command / channel / column / tool / key / notice / preference / surface | [`architecture/views/04-seams.md`](architecture/views/04-seams.md) |
| Which process owns a fact and who may write it | [`architecture/views/05-state-ownership.md`](architecture/views/05-state-ownership.md) |
| What a word means, and which requirement owns it | [`../CONTEXT-MAP.md`](../CONTEXT-MAP.md) and the `CONTEXT.md` it names |
| Which evidence re-verifies an area | [`proofs/README.md`](proofs/README.md) — the proof registry |
| What is owed, what stands in, what was decided | [`architecture/codebase.md`](architecture/codebase.md), the ADRs |
| How the record is laid out, and how long one document may be | [`README.md`](README.md) — the document budget |

Every package is `@rotaris/<name>` and exports through `src/index.ts`; `@rotaris/ui` also exports
`./design-system`. Tests are **co-located** with the unit they cover (`<unit>.test.ts` beside
`<unit>.ts`), so a package's test glob is `packages/<name>/src/**/*.test.ts` and the narrowest
verification is `pnpm vitest run <path>` (see [`../AGENTS.md`](../AGENTS.md) for the command set).

## Composition roots — `apps/desktop/src/`

The only importers of `electron`. One process each, except the renderer, whose role comes from its route.

| Root | Owns | Open first |
|---|---|---|
| `main/` | windows and dialogs, `runCommand`, the update relay, preferences, provider sign-in, notices, process supervision, the requirements actor stamp, project-initialization coordination, **the updater** (ADR-0054: the flavour, the feed, the compiled-in key set, the install sequence, the strategies, the pending update under `<data>/updates/` and its revalidation), the verification driver seam, **the ACP surface** (PD-MCP-006: `acp-surface.ts` — the switch, the endpoint process, the record; `acp-sessions.ts` — the coordinator holding the four sessions and every rule; and the `rotaris --acp` bridge, `acp-bridge.ts` with its engine in `acp/`, also run by the Node entry `acp/headless.ts` with `acp/host-rules.ts` and a Linux host launcher `apps/desktop/scripts/acp-host.sh`), what the renderer's permission requests are granted (`permissions.ts`), dictation's transcription (`dictation/`: the port, the whisper and endpoint clients, and the endpoint's stored credential) | `commands/` (one facet per command family, `context.ts` for what main hands them), `index.ts` (`runCommand` and the handler table), `main-windows.ts`, `windows.ts`, `notices.ts`, `initialization.ts`, `driver.ts`, `updater/updater.ts` (the orchestrator; `electron.ts` beside it is the one file of the updater that touches Electron) |
| `preload/` | the one frozen bridge — `window.rotaris`: `command`, plus one `subscribe` per channel | `index.ts` |
| `renderer/` | the React roots; role by route (main, approval, pause, hook-review, provider, persona, terminal, rows-proof) | `shell.ts` (what a window has: the bridge, the replica, the stacks, the theme), `session-actions.ts` (the gestures against the followed session, with its tests), `session-view.ts` (what a transcript surface reads, and `useNeedsRecovery`, REQ-CHAT-008's recovery fact the roots share), `recovery-wiring.test.ts` (a source test pinning how the Workspace root, the Overview root (for its delegation cards) and a persona window hand that fact on — the roots themselves have no test environment), `windows.tsx` (every role but `main`), `main.tsx` (the main window, and `boot`) |
| `run-host/` | one live session: runs, turns, tools, hooks, MCP, the skill catalog, configuration Tier B, checkpoints, terminal streams | `dispatch.ts` (one request in, one reply out), `host.ts` (`createRunHost` — everything the process holds), `index.ts` (the entry: build it, listen), `launch.ts`, `loop.ts`, `tools.ts`, `configuration.ts`, `scripted-client.ts` (the proofs' stand-in) |
| `workspace-service/` | workspace identity, store open and **migrate**, backup and restore, configuration Tier A, delivery, traceability, the requirements adoption assistant (domain 22), improvements, saved prompts | `index.ts`, `delivery.ts`, `traceability.ts`, `adoption.ts` |
| `inbound-listener/` | the one loopback MCP surface the product serves for external agents (ADR-0067; REQ-MCP-119..130): the loopback bind on an ephemeral port, the per-exposure bearer token and the `Host`/`Origin` checks, six tools including `rotaris_control_run` (PD-MCP-007), `rotaris_start_run`, `rotaris_run_status`, `rotaris_stop_run` (PD-MCP-005) and the project chat's two (PD-ORCH-024). A `utilityProcess` of its own; it holds no session lock and no store | `index.ts`, `transport.ts`, `surface.ts`, `guards.ts`, `host.ts`, `protocol.ts` |
| `acp-endpoint/` | the ACP surface's owner-private endpoint (PD-MCP-006, ADR-0069): the Unix socket (`0600`) or named pipe main places, the per-exposure token compared on every hello, the 4 MiB frame bound and the link's validation, and the relay of validated requests to main. A `utilityProcess` of its own, forked when ACP is switched on; it holds no lock, store or session | `index.ts`, `server.ts`, `host.ts` |

## Packages — `packages/`

Listed foundation-first, which is also dependency order. "Root" is the composition root that instantiates it.

| Package | Owns | Open first | Root | Glossary |
|---|---|---|---|---|
| `kernel` | `Result`, ids, clocks and time, redaction, similarity, the glob dialect (`glob.ts`, shared by the `glob` tool and a delegated child's write scope), exact decimal money (`money.ts`, the one place arithmetic on an amount lives — ADR-0031, `rotaris/money-only-in-money-ts`), a count's agreeing noun (`count-noun.ts`, `countNoun` — REQ-SHELL-044, every package's one wording of a count; `tools/check-plural-markers.mjs` fails `pnpm lint` on a literal "(s)" in a drawn string), the hand-off budget (`hand-off.ts`, `HAND_OFF_BUDGET` — `PD-TOOLS-006` revision 9, read by the engine's hand-off blocks and by `delegate`'s description), and the re-export of the generated requirement symbols (`src/generated/requirements.ts` — gitignored, written by `pnpm symbols`; never edited by hand) | `result.ts`, `time.ts`, `clock/`, `redaction.ts` | every root | — |
| `i18n` | the message catalogues, one JSON file per language, and what reads them: `t`, `rich`, number and date formats, the running language (ADR-0070) | `index.ts`, `catalogues/en.json`, `languages.ts` | main, renderer | — |
| `contracts` | every cross-boundary type: channels, commands, the child process protocol, control, requirements, tools, hooks, notices, theme data, roles | `commands.ts`, `channels.ts`, `process-protocol.ts` | every root | — |
| `platform` | OS facts and side effects that are not `electron`: directories, the YAML document model, single-instance, machine id, liveness, clocks, the preference store, the installed product version, the one Chromium switch a launch of the product's own executable inherits (`--no-sandbox`, OQ-82), the two variables naming the artifact a launch started from and their take out of main's environment (`artifact-environment.ts`, ADR-0054), the Linux process table a background session's SIGINT is checked against (`process-group.ts`, OQ-135), how a utility process ends when nothing else ends it (`utility-process.ts`: the last-resort handler and the parent-pid watch, R-091), the one protection adapter the credential store and `secrets.yaml` share (`protection.ts`: `0600` on POSIX, the explicit owner-only ACL on Windows, both read back — REQ-PROVIDER-016, REQ-CONFIG-216; moved in from `providers/credentials/protect.ts` 2026-11-09) | `dirs.ts`, `preferences.ts`, `document.ts`, `protection.ts`, `instance.ts`, `version.ts`, `chromium-switches.ts` | main, run-host, workspace-service | — |
| `store` | the SQLite schema and its migrations, the DAL, open/lock/rings, backup and restore primitives, delivery and improvement tables | `schema.ts` (append a `Migration`, never edit a shipped one), `dal.ts`, `open.ts` | workspace-service (migrate), run-host (read/write) | [`store/CONTEXT.md`](../packages/store/CONTEXT.md) |
| `config` | the three-tier layered configuration, its loader, validators and comment-preserving writers; portable skills; instruction-file discovery and merge; project initialization; the setup-manifest schema (REQ-STARTUP-058: what `apps/desktop/resources/setup-manifest.json` must be) | `load.ts`, `profile-catalog.ts`, `run-profiles.ts`, `profile-layer.ts`, `profile-record.ts`, `merge.ts`, `tiers.ts`, `writers.ts`, `sections/`, `skills/`, `instructions.ts`, `init/`, `setup-manifest.ts` | run-host (Tier B), workspace-service (Tier A), main (init); `tools/release-guard` (the shipped defaults, the setup-manifest schema) | [`config/CONTEXT.md`](../packages/config/CONTEXT.md) |
| `model` | the model port and its clients — the default backend, the AI-SDK client, the scripted client, reasoning, reported cost | `ports.ts`, `default-backend.ts`, `ai-sdk-client.ts`, `scripted-client.ts` | run-host | — |
| `hooks` | lifecycle hooks: the matcher, the runner, the trust gate, policy, external import | `engine.ts`, `matcher.ts`, `runner.ts`, `trust.ts` | run-host | [`hooks/CONTEXT.md`](../packages/hooks/CONTEXT.md) |
| `providers` | the frozen provider catalogue, the credential store (its protection adapter is `@rotaris/platform`'s, shared with `secrets.yaml`), sign-in, discovery, slot assignment, `project_settings.yaml` | `catalogue.ts`, `credentials/`, `signin.ts`, `discovery.ts`, `slots.ts` | **main only** | [`providers/CONTEXT.md`](../packages/providers/CONTEXT.md) |
| `engine` | the run: sessions, the session writer, the projection owner, the run and turn loops, stop conditions, compression, resilience, the supervisor, children, intent, playbooks, session artifacts, improvements | `sessions.ts`, `session-writer.ts`, `run/run.ts`, `run/turn.ts`, `run/supervisor.ts`, `children/`, `artifacts/` | run-host | [`engine/CONTEXT.md`](../packages/engine/CONTEXT.md), [`engine/src/artifacts/CONTEXT.md`](../packages/engine/src/artifacts/CONTEXT.md) |
| `agent-tools` | the tool registry, policy, the permission gate, approvals, egress, OS confinement, the tool executors, the headless terminal stream, the workflow isolate and its journal (ADR-0068) | `registry.ts`, `gate.ts`, `policy.ts`, `tools/`, `terminal/streams.ts`, `confinement/`, `workflow/` | run-host (`run-host/tools.ts` wires executors) | [`agent-tools/CONTEXT.md`](../packages/agent-tools/CONTEXT.md) |
| `mcp` | the MCP client: the owned stdio transport, tool discovery, the health probe, per-session connections | `client.ts`, `transport.ts`, `discovery.ts`, `sessions.ts` | run-host | [`mcp/CONTEXT.md`](../packages/mcp/CONTEXT.md) |
| `workspace` | workspace-scoped work outside a run: backup, restore, traceability, the requirements adoption assistant and the surveyed shape (`adoption/`, domain 22: `shape.ts` validates and executes a shape, `survey.ts` is the read-only agent's loop, `writeback.ts` the two writes into a document), delivery, version control, improvements | `restore.ts`, `traceability/`, `delivery/`, `git/` | workspace-service | [`workspace/CONTEXT.md`](../packages/workspace/CONTEXT.md), [`git/CONTEXT.md`](../packages/workspace/src/git/CONTEXT.md), [`traceability/CONTEXT.md`](../packages/workspace/src/traceability/CONTEXT.md) |
| `shell` | the child-process link, the update relay and the bound on refusal lines both of main's boundaries share (OQ-485) | `process-link.ts`, `relay.ts`, `refusal-fold.ts` | main | [`shell/CONTEXT.md`](../packages/shell/CONTEXT.md) |
| `ui-core` | renderer state with no React in it: the transcript replica, the notice store, the per-window acknowledgement stack, pure requirement display mapping | `replica.ts`, `notice.ts`, `acknowledgements.ts`, `requirements/display.ts` | renderer | — |
| `ui` | every drawn surface: the shell and views, the dialogs, the design system, the transcript engine, the terminal display, Markdown, the slash catalogue, the command vocabulary, Settings, the Library | `AppShell.tsx`, `design-system/`, `transcript/`, `settings/`, `commands/` | renderer | [`ui/CONTEXT.md`](../packages/ui/CONTEXT.md) |

`tools/` holds build-time and lint-time code, not product code: `tools/eslint-rules/` (`rotaris/no-bare-timers`,
`rotaris/requirement-citations-resolve`
and their siblings), `tools/symbol-artifact/` (the generator behind `pnpm symbols`, and `ensure.mjs`, the
plugin `electron.vite.config.ts` carries so a build writes the symbols when they are absent), `tools/release-naming/` (the
artifact names, the SBOM's name `sbomName` — never an artifact kind, PD-STARTUP-012 — and the release-tag grammar), `tools/release-guard/` (`pnpm release:guard <tag>`, the pre-build version
and package-pin guard; `cli.mjs` boots `src/guard.ts` through Vite's module runner because it reads `@rotaris/config`'s
source), `tools/release-pipeline/` (since 2026-10-22 `pnpm release:pipeline` — the tag workflow's stages after the
guard: the checksum manifest over the artifacts and the SBOM (`assets.mjs`, PD-STARTUP-012), its signature, the key record `key-record.json` and the release body; open `cli.mjs`; its
`verify` reads the updater's own `apps/desktop/src/main/updater/keys.ts`; tests in `*.test.ts` beside it), `tools/release-owner/` (`pnpm release:owner cut|watch|publish|publish-draft <tag>` — since 2026-12-09
(PD-STARTUP-015) a release dispatched on `main` and followed through `gh api`, and the draft's publication
`release-publish.yml` runs; R-142, R-145; open `cli.mjs`), `tools/notices/` (the generator behind
`pnpm notices` — `THIRD-PARTY-LICENSES.txt` and its validation, open
`notices.mjs`; the three tables beside it are the reviewed exceptions, the release inputs and the bundled fonts;
tests in `notices.test.ts`), `tools/build-id/` (the writer behind `pnpm build-id` — `build-id.txt`, REQ-SHELL-140's
build identifier, open `build-id.mjs`; tests in `build-id.test.ts`), `tools/sbom/` (since 2026-11-02 the writer behind
`pnpm sbom:write <tag> <dir> <platform>` — the release's CycloneDX SBOM from pnpm's own `sbom` command, Electron added,
named by `tools/release-naming`'s `sbomName`; open `sbom.mjs`, tests in `sbom.test.ts`; R-091, PD-STARTUP-012), `tools/runtime-audit/` (since
2026-11-04 the blocking audit of the shipped runtime behind `pnpm deps:audit:runtime` — Electron's advisories read out of the whole tree's
`pnpm audit --json`, which `--prod` cannot see; open `runtime-audit.mjs`, tests in `runtime-audit.test.ts`; R-091), `tools/requirement-coverage/` (the report behind
`pnpm req-coverage` — every live shipping requirement's implementation, test and proof citations; `--check` in `pnpm lint` holds `baseline.json`, the uncited per domain, which only shrinks; `--since`
the identifiers a branch adds and drops, `--drift` the requirements changed after their code; open
`coverage.mjs`, tests in `coverage.test.ts`), `tools/test-support-naming/` (since 2026-10-15 the one guard that a module
only tests reach is named `<unit>.test-support.ts` in every package under `packages/`, and since 2026-11-01 in
`apps/desktop`'s `src/` and `scripts/`, and that nothing an entry reaches imports one; `test-support-naming.test.ts`),
`tools/vitest-config.test.ts` (the mock hygiene `vitest.config.ts` sets), `tools/proof-registry/` (the proof registry behind `pnpm proofs:index` —
`registry.mjs` holds one record per proof entry, `generate.mjs` renders `docs/proofs/README.md` and `pnpm lint` fails
when it is stale, `flags.mjs` reads the flags a proof script takes from its own argv, and `registry.test.ts` holds
the registry to the tree), `tools/proof-run/` (`pnpm proofs:run`, since 2026-11-20 — one build, then the named proof
suites or the plan's side by side, each told `--skip-build` where its registry record lists the flag; open `run.mjs`,
tests in `run.test.ts`), `tools/verify-plan/` (`pnpm verify:plan` —
given a diff, the gate, the complete affected proof suites, the architecture documents and the requirements its files cite (since 2026-11-02, read through `tools/requirement-coverage/`); an unmapped path requires
explicit review; open `plan.mjs`, tests in `plan.test.ts`), `tools/dev-time/` (since 2026-10-18 the recorder behind
`pnpm dev-time` (R-075) — measured spans of setup, build, each gate stage, proofs, repairs and repeated rebases, one
JSON record a span in an append-only log, `~/.rotaris/dev-time/log.jsonl`; transparent since 2026-10-19 — `pnpm
check`, `pnpm build`, the wrapped stage scripts, the proof harness libraries and the `tools/worktree/` steps record
themselves; open `dev-time.mjs` and `cli.mjs`; tests in `dev-time.test.ts`), `tools/worktree/` (since 2026-10-19 the
wrappers behind `pnpm worktree:new` and
`pnpm worktree:land` — a branch in a worktree beside the checkout with its dependencies, electron's `dist/` and a
preflight; and the local verification that hands a branch over for a pull request: rebase onto `origin/main` and
the gate on that exact head in a detached tree, pushing and merging nothing and running no proof suite, and with
`--pr <n>` a read of the pull request's remote checks (`docs/clean-room/agent-workflow.md`) — and the report behind
`pnpm worktree:overlaps`: every branch worktree's files against its fork from `origin/main`, the files two
branches share, and where `origin/main` moved too; open `new.mjs`, `land.mjs` (with `pr.mjs` for `--pr`) and
`overlaps.mjs`, tests
in `new.test.ts`, `land.test.ts` and `overlaps.test.ts`), `tools/archive/` (since 2026-11-01 the migration behind
`pnpm archive:migrate`, R-092 — moves each settled open question, each ruling the specification carries, each ADR's
history, each repaired defect note and a withdrawn or superseded requirement's text beyond its definition to `docs/archive/` and repoints their links; `--check` in `pnpm lint` from the
first migration on; open `migrate.mjs`, which runs the kinds `owner-decisions.mjs`, `adr-history.mjs`, `defects.mjs` and `spec.mjs`, then `manifest.mjs` (the
archive's hashes, `docs/archive/manifest.json`),
over the shared `text.mjs` (`spec.mjs` reads the definition shapes from `tools/symbol-artifact/definitions.mjs`, the generator's own), tests beside each), and the standalone checks `pnpm lint` runs
before ESLint. `apps/desktop/launcher/` (since 2026-10-23) is the portable's launcher stub — a Rust crate with no dependency, built by
`cargo build --release` from `pnpm package` and `pnpm portable-proof`; open `src/main.rs`, its unit tests run with `cargo test
--release` there — and `apps/desktop/scripts/lib/portable.mjs` assembles the portable around it (ADR-0054 P4).
`pnpm package` (`apps/desktop/scripts/package.mjs`) runs the notices and build-id steps before freezing;
what the artifact must then carry is checked by `scripts/lib/about-assets.mjs`, which `afterPack` loads, and what it
says when it ends is `scripts/lib/package-verdict.mjs`'s.

## Where a thing is not where you would guess

Each of these was decided; the authority is in brackets, and none of them is safe to "correct".

- **The `rotaris --acp` bridge lives in `main/` and never runs main** — ADR-0069 point 1. `main/acp-bridge.ts` is main's
  second import, after `sentinel.ts`; with `--acp` it holds main's body behind a top-level `await` and runs the bridge
  (`main/acp/`) in the browser process with no window, because the packaged binary's `runAsNode` fuse is off. Its rules are
  not its own: every act is a link request main's `acp-sessions.ts` answers.
- **Portable skills live in `config`, not `workspace`** — ADR-0063; the run host has no `workspace` edge,
  and skills are injected at agent construction. The *vocabulary* still belongs to `workspace/CONTEXT.md`.
- **Instruction files live in `config` for the same reason** — `PD-WORKSPACE-002`. `config/src/instructions.ts`
  holds the discovery, the enabled set and the merge (pure over an injected home, platform and read port);
  `config/src/sections/instructions.ts` holds the `instructions:` policy. The run host composes the block at
  agent construction beside the skill catalog (`run-host/skills.ts`), and the settings screen reads both the
  inventory and the policy off the one configuration snapshot. Which file the policy uses, switches off or replaces
  by an override is `contracts/src/instruction-files.ts` (`instructionFileStates`, `PD-CONFIG-017` revision 2): the
  enabled set filters by it, and the settings screen states it per file.
- **Project initialization lives in `config`, and its coordinator in `main`** — ADR-0064. The marker's one
  writer is the workspace service; the one shipped task's work is the run host's.
- **Credentials and provider sign-in are `main`'s alone** — ADR-0030. The run host is *leased* a resolved
  bearer per run and never reads `tokens/`.
- **The terminal is split in two** — `agent-tools/src/terminal/` runs the PTY and the headless emulator;
  `ui/src/terminal/` draws it. They meet at a stream id.
- **One row renderer, one Markdown renderer** — `ui/src/transcript/Row.tsx` (a pure function of its props)
  and `ui/src/markdown/`. Nothing renders either a second way.
- **Design-equivalent controls exist only in `ui/src/design-system/`** — `tools/check-ui-language.mjs`
  fails `pnpm lint` on one written anywhere else in `ui/src` or `apps/desktop/src/renderer`.
- **The engine and the tools do not import each other** — the run-host root fills the engine's `ToolPort`
  with the gate (`run-host/tools.ts`).
- **A long record is a folder behind its own file** — [`docs/README.md`](README.md), "The document budget", lists
  them. `spec/NN-<domain>.md`, `product/directives.md`, `architecture/open-questions.md`, `architecture/codebase.md`,
  `architecture/README.md` and the others it names are indexes; their text is in the folder of the same name beside
  each (`directives/` holds one file per directive). A gate that reads one whole reads it through
  `tools/record-parts.mjs`. **Its settled entries are in `docs/archive/`**, under the same path ("The archive" in the
  same README): a gate that asks what the record holds reads both (`readRecordWithArchive`).
- **The delegation graph and the agent activity table are the Overview's, and still say `mission`** — `PD-SHELL-015`
  retired the Mission view and `PD-MONITOR-009` put its two cards on the Overview: `ui/src/DelegationCards.tsx`
  (`MissionView.tsx` until 2026-11-11), drawn by `ui/src/OverviewView.tsx`. The class prefix `mission__`, the test ids,
  the `mission` area of `tools/verify-plan/map.mjs` and `pnpm mission-proof` keep the word; `contracts/src/views.ts`
  lists six primary views and holds `mission` in `RETIRED_VIEW_IDS`.
- **Theme data the main process needs before first paint is in `contracts/src/theme/`**, because `main`
  cannot import `ui`.
- **`apps/desktop/` is the application, not a copy of `packages/`** — the one member of `apps/`, the
  `@rotaris/desktop` workspace package that depends on every `@rotaris/*` package and holds the five
  composition roots, which nothing under `packages/` duplicates. Its `node_modules/` is pnpm's per-package link
  folder (`@rotaris/*` symlinks), ignored and never tracked. The application's own manifest holds only `dev`,
  `build`, `preview` and `package`; `packages/*` hold no scripts.
- **The proof scripts are root `package.json` scripts whose files sit in `apps/desktop/scripts/`** — each id
  is `node apps/desktop/scripts/<id>.mjs`, because a proof launches the built application
  (`apps/desktop/out`), and `tools/proof-registry/registry.test.ts` and `tools/verify-plan/plan.test.ts` pin
  every proof id as a root script by name. `pnpm <id>` is how `pnpm verify:plan` and
  `tools/dev-time/` reach them, and `pnpm proofs:run` reads the script each id
  names, so the entries do not move without those.

## The largest files, and what they are

Five files carry a disproportionate share of the product. Open them by symbol rather than by reading them
top to bottom, and add to the module beside them where the seam allows.

`apps/desktop/src/main/index.ts` (`runCommand`) and `apps/desktop/src/main/commands/` (the handler it calls) · `apps/desktop/src/renderer/main.tsx` (the main window's six views and `boot`; the other roles are in `windows.tsx`)
· `apps/desktop/src/run-host/dispatch.ts` (the child's dispatch, over the host `host.ts` builds) · `packages/engine/src/run/run.ts` (the run
loop) · `packages/store/src/dal.ts` (every query).

## Maintenance

This file is navigation, not record. Change it when a package appears, moves or changes what it owns; when
an entry point named here moves or is renamed; or when one of the "not where you would guess" entries stops
being true. Leave it alone for a bug fix, an internal refactor, or a file it does not name. The architecture
views carry their own, stronger obligation — see [`architecture/views/README.md`](architecture/views/README.md).
