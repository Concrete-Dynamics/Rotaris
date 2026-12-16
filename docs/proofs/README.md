# The proof registry — which proof covers what

> **Generated** by `pnpm proofs:index` from [`tools/proof-registry/registry.mjs`](../../tools/proof-registry/registry.mjs);
> `pnpm lint` fails when this file is stale. Edit the registry, not this file.

Every proof launches the **built** application against a scratch profile and measures a mechanism in the
product rather than in a unit test. `pnpm check` — symbols, typecheck, lint, tests — is the gate every change
passes before it lands; these are the evidence beside it. Two rules govern their use, stated in
[`AGENTS.md`](../../AGENTS.md): run the whole suite a part touches, not the one script named after it — a change
that moves a shared seam breaks a neighbour's proof — and treat a red as a defect of the product until the
harness is shown to be wrong. The pull request’s Linux proofs job runs the affected suites on the test merge
against its base. When the plan names `linux-acceptance-proof`, a separate manual dispatch tests the installed Debian package.
Local runs are for diagnosis, not merge evidence.

`pnpm <id>` runs an entry; the flags column is what a runner may pass it, `--skip-build` reusing the current
build where it stands, `--only=<scenario>[,…]` running a proof's named scenarios alone (a PARTIAL run: only the
whole script is a proof of its area; `<id> --list` names them). `pnpm proofs:run --plan` runs every proof the
diff's plan names, one preflight and one build first, and refuses while the plan says REVIEW REQUIRED until
`--reviewed`; `pnpm proofs:run --smoke` is the built desktop app's readiness check (the records' `smoke`
scenarios) and no suite pass. A plan with suites owed elsewhere exits nonzero. `--full` is the automatic
regression set for the current host only, including its prerequisite checks. Neither mode runs manual endpoints.
Unless its platform clauses say otherwise an entry runs to its end on Windows, Linux and
macOS; on a headless Linux host that means a display (`xvfb-run -a -s "-screen 0 1600x1000x24"`, the wrapper the
CI proofs job uses; without `-s` the 1280-px screen leaves the inspector a closed drawer, and `pnpm preflight` fails it).
`live-run` is the one entry that spends real money against a metered endpoint; it is never automatic, and
`slice-proof` runs on its terms. A proof's detailed record — what it measures, version by version — is the
document its name links to.

## How a proof launch is bounded

No proof hangs on a launch that overruns. Every launch a script starts itself goes through
`lib/bounded-launch.mjs`'s `spawnBounded`, and a driven one through the driver's `stopApp`. Two launches are neither,
and `lib/launch-sites.test.ts` names them with their reasons: `code-intel-proof`'s branch, a stdio server whose RPC
client fails every request when it dies or hangs, and `live-run`'s `runElectron`, whose bound is SIGKILL reported as
a signal, never as a clean exit, and whose wait settles on the main process's exit and a bounded drain of its pipes
(`lib/settle-launch.mjs`), so a process of a killed main that keeps them open cannot hold the run past its bound. A
live-run launch that overruns or exits non-zero is a failed check of its scenario, its session preserved, and the run
ends through `lib/run-ending.mjs`, which writes `results.json` and the manifest whatever ends it
([note](../archive/defects/a-live-run-launch-overrun-leaves-no-results-or-failed-session-export.md)). Any other bare
`spawn` of Electron fails that test. At its bound the
application is sent SIGTERM with its pipes still open, and it answers: its quit path runs and it exits within a
fraction of a second. SIGKILL follows a grace only if it does not. The proof then fails with the launch's last log
lines. `lib/launch-sites.test.ts` refuses a `spawnSync` launch of Electron: its timeout closes the pipes as it signals,
so the quit path's lines are lost, and it reports the overrun as exit status 0 with only `error.code` `ETIMEDOUT` to
show it, which a check of the status passes as a clean exit. (Before the application's EPIPE loop was repaired on
2026-09-29 it did not return at all.)
([note](../archive/defects/proofs-launched-through-spawnsync-cannot-end-an-overrun-launch.md)).

A launch ends with its whole process group, not with its main process alone. Since 2026-10-07 a driven launch leads a
process group of its own as a `spawnBounded` one does, and both drain it once the main process has exited
(`drainGroup`): whatever of that group is still running three seconds later, an Electron helper or a child the app started
in it, is ended with SIGKILL and named on the proof's standard error as `bounded-launch: … outlived it …`. Since fin34 the
drain also reaches a child the app puts in a process group of its own (a project-setup step, `packages/mcp/src/setup.ts`),
on Linux, by an `XDG_DATA_HOME` the launch was given in its environment (since `3c54f02` never one it inherited from the
proof's own shell, so a launch given none is not swept this way): it is given REQ-WORKSPACE-092's 5 s and a second's margin to
end by itself, then ended with SIGKILL and named as `bounded-launch: … in group(s) of their own outlived …`
([note](../archive/defects/a-proof-can-exit-while-a-setup-step-the-app-started-in-its-own-process-group-is-still-ending.md)). A proof that exits or is
signalled takes every live group with it. Before that, `layout-proof`, `driver-proof` and `workspace-proof` exited beside
their own zygotes and a Git view's `git diff`
([note](../archive/defects/a-proof-exits-while-processes-of-the-app-it-launched-still-run.md)).

## The run

| Proof | What it measures | Requires | Flags | Platforms | Neighbours |
|---|---|---|---|---|---|
| [`part-h-proof`](part-h-proof.md) | the loop supervisor and `continue` (ADR-0059), and the plan correction around a plan left open | — | `--skip-build` | all hosts | `part-j-proof`, `continuation-proof`, `plan-gate-proof`, `resilience-proof`, `compression-proof`, `mission-proof`, `todo-proof` |
| [`part-j-proof`](part-j-proof.md) | the control channel: queued messages, steering, pause and resume, the message-limit pause, a close during a run, and two windows at once (PD-SHELL-009) | — | `--skip-build` | all hosts | `part-h-proof`, `driver-proof`, `exit-trace-proof`, `notice-proof`, `approvals-proof`, `updater-proof` |
| [`continuation-proof`](continuation-proof.md) | PD-ORCH-004 revisions 3 and 4: a child cut off while making progress leaves a continuation offer a later root takes up | — | `--only=<scenario>[,…]`, `--skip-build` | all hosts | `part-h-proof`, `resilience-proof`, `mission-proof` |
| [`plan-gate-proof`](plan-gate-proof.md) | the plan gate held, edited and answered (ADR-0062) | — | `--skip-build` | all hosts | `part-h-proof`, `mission-proof` |
| [`resilience-proof`](resilience-proof.md) | the model ladder, the waits and the fallbacks, against scripted faults, and the recovery surfaces they raise | — | `--only=<scenario>[,…]`, `--skip-build` | all hosts | `part-h-proof`, `continuation-proof`, `compression-proof`, `mission-proof`, `notice-proof` |
| [`compression-proof`](compression-proof.md) | context compression and its timeline entries (ADR-0060), and the counts it reports | — | `--skip-build` | all hosts | `part-h-proof`, `resilience-proof`, `mission-proof` |
| [`checkpoint-proof`](checkpoint-proof.md) | the capture at iteration close through to the desktop restore (ADR-0039) | — | `--skip-build` | all hosts — its `hook-capture` launch reads a hook-written file on POSIX hosts (REQ-HOOKS-082) | `sessions-proof`, `restore-kill-proof`, `git-proof` |
| [`sessions-proof`](sessions-proof.md) | the session browser's actions: repair, delete with ref cleanup, the exports | — | `--skip-build` | all hosts | `checkpoint-proof`, `store-resolution-proof` |
| [`restore-kill-proof`](restore-kill-proof.md) | ADR-0058's restore killed between its two renames, and the next open putting the displaced store back (OQ-266) | — | `--trials=<n>` | all hosts | `checkpoint-proof`, `store-resolution-proof`, `workspace-proof` |
| [`store-resolution-proof`](store-resolution-proof.md) | a store's place holding no store, and a store that fails its integrity check, resolved in Settings › Project — the refusal, the restore, the new store, the set-aside (OQ-281, OQ-477) | — | `--skip-build` | all hosts | `sessions-proof`, `restore-kill-proof`, `workspace-proof` |

## Tools

| Proof | What it measures | Requires | Flags | Platforms | Neighbours |
|---|---|---|---|---|---|
| [`fetch-proof`](fetch-proof.md) | `fetch` and its egress policy, read from saved configuration at every call | — | `--skip-build` | all hosts | `terminal-stream-proof`, `mcp-proof` |
| [`edits-proof`](edits-proof.md) | the edit directives PD-TOOLS-014 to PD-TOOLS-020, on a CRLF, tab-indented fixture | — | `--skip-build` | all hosts | `tool-shapes-proof`, `live-run` |
| [`questions-proof`](questions-proof.md) | `ask_questions`, the trailer row, the stepper, the two control operations | — | `--skip-build` | all hosts | `approvals-proof`, `transcript-proof` |
| [`approvals-proof`](approvals-proof.md) | approval waits through real dialogs under `ask`, the away and session rules included (PD-TOOLS-004/005/011) | — | `--only=<launch>[,…]`, `--skip-build` | all hosts | `questions-proof`, `part-j-proof`, `acp-proof` |
| [`todo-proof`](todo-proof.md) | the todo source priority, write-through edits, the pane | — | — | all hosts | `mission-proof`, `delegation-proof`, `part-h-proof` |
| [`attachments-proof`](attachments-proof.md) | content validation, ceilings, the capability gate, durable metadata | — | — | all hosts | `artifacts-proof`, `transcript-proof` |
| [`artifacts-proof`](artifacts-proof.md) | the session artifact store, the Artifacts tab, the inspector | — | `--skip-build` | all hosts | `library-proof`, `retrospective-proof`, `attachments-proof` |
| [`mcp-proof`](mcp-proof.md) | MCP declared three ways, against a real fixture server (ADR-0033/0034) | — | `--skip-build` | all hosts — its `.cmd`-runner check (REQ-MCP-113) is asserted on win32 only and stated not applicable elsewhere; the rest of the launch is measured on every platform | `fetch-proof`, `injection-proof`, `code-intel-proof`, `skills-proof` |
| [`code-intel-proof`](code-intel-proof.md) | the bundled code-intelligence runtime and its manifest (ADR-0035) | code-intelligence bundle | `--steps=<launch numbers or ranges>`, `--keep`, `--skip-build` | all hosts — its window sampler is Windows-only; elsewhere section 1 records the no-window check **not measured** with its reason (the instrument is missing, not the requirement) | `mcp-proof`, `injection-proof`, `init-proof`, `live-run` |
| [`skills-proof`](skills-proof.md) | portable skill discovery, with a scratch home and a scratch machine-wide root (ADR-0063) | — | `--skip-build` | all hosts — its scratch machine-wide root is exercised off Windows only (`ROTARIS_CAPTURE_SKILLS_MACHINE`) | `injection-proof`, `mcp-proof` |
| [`injection-proof`](injection-proof.md) | workspace-context injection as the model port received it — order, the per-file switches, a worktree's execution root — and REQ-WORKSPACE-049's cold-cache p95 | — | `--skip-latency`, `--latency-runs=<n>`, `--skip-build` | all hosts — the cold-cache latency reading is cold only on Linux; elsewhere it is labelled WARM and is not assessed against the bound | `mcp-proof`, `code-intel-proof`, `skills-proof` |
| [`sandbox-proof`](sandbox-proof.md) | OS-level confinement (ADR-0022): the host's own verdict, the refusal path where no backend exists, and REQ-SANDBOX-127's effects where one does | — | `--skip-build` | all hosts — its effects (REQ-SANDBOX-127) run only where a backend exists — bwrap on Linux, Seatbelt on macOS; on win32 and on Linux without bwrap it proves the refusal path | `terminal-proof`, `terminal-stream-proof` |
| [`terminal-stream-proof`](terminal-stream-proof.md) | the stream in the run host against a real PTY (ADR-0021), each command spelled in the host's shell | a packaged build for `--packaged` | `--packaged` | all hosts — its real-PTY section spells each command in the host's shell: PowerShell on Windows, the POSIX shell elsewhere (REQ-TOOLS-104) | `terminal-proof`, `sandbox-proof`, `tool-shapes-proof`, `fetch-proof` |
| [`tool-shapes-proof`](tool-shapes-proof.md) | two shapes of a tool call the live run could not be sure to ask: a terminal call's hard cap, and `write_file` with no operation | — | `--skip-build` | all hosts | `edits-proof`, `terminal-stream-proof` |
| [`delegation-proof`](delegation-proof.md) | three delegation features no built-app run had driven: follow-up, `delegates_to`, and swarm | — | `--skip-build` | all hosts | `mission-proof`, `todo-proof` |

## Configuration and startup

| Proof | What it measures | Requires | Flags | Platforms | Neighbours |
|---|---|---|---|---|---|
| [`config-proof`](config-proof.md) | hand-authored, commented files surviving every write (ADR-0036/0037) | — | `--skip-build` | all hosts | `settings-proof`, `notice-proof` |
| [`init-proof`](init-proof.md) | project initialization resolved once per workspace open (ADR-0064) | code-intelligence bundle | `--skip-build` | all hosts | `workspace-proof`, `notice-proof`, `code-intel-proof` |
| [`workspace-proof`](workspace-proof.md) | reaching a project folder from inside the application: resolution, gates, switch, and the initialization run's lifecycle | — | `--skip-build` | all hosts — scenario 8d kills the run host through `/proc` (Linux); scenarios 13b and 13c exercise the data and config directories off Windows and on Linux (REQ-STARTUP-145) | `init-proof`, `notice-proof`, `store-resolution-proof`, `restore-kill-proof`, `exit-trace-proof`, `onboarding-proof` |
| [`settings-proof`](settings-proof.md) | the Settings categories and the save bar, and the forms' Unset and announcement behaviour | — | `--skip-build` | all hosts | `config-proof`, `updater-proof`, `palette-proof`, `mode-reset-proof` |
| [`updater-proof`](updater-proof.md) | the updater on the one path a development host can execute, a planted pending update left byte-for-byte, and the two artifact variables' isolation | — | `--skip-build` | all hosts — the check, download, apply and restart against a real artifact are owed to the next Windows package (a Windows x64 host, deferred with the pipeline under R-071; IC-3 binds Linux and macOS artifacts), so the unsaved-settings guard is unit-tested over fakes and no development-host launch reaches it | `settings-proof`, `part-j-proof`, `portable-proof`, `linux-acceptance-proof` |
| [`linux-acceptance-proof`](linux-acceptance-proof.md) | the Linux artifact held to ADR-0066's acceptance criteria on the host it runs on — since PD-STARTUP-013 revision 2 the installed Debian package: the exact package the build made, installed by the package manager and verified against it, its entry started by an ordinary user over five independent launches (AC-1), first paint inside five seconds (AC-2), a second launch handed to the first (AC-4), and every launch's renderers sandboxed as /proc shows them with nothing running as root (a seccomp filter beyond the browser's, no_new_privs, a deeper PID namespace, no disabling switch; evidence, not a guarantee); the AppImage beside it read as data only, deferred on Ubuntu 24.04 and measured by `--appimage` elsewhere | an installed Debian package `pnpm package` built on Linux, its `.deb` beside the build's `load-proof.json` under `apps/desktop/release/` (or `--deb=<path>`), installed by the package manager in an isolated machine first | `--deb=<path>`, `--deb-sha256=<hex>`, `--appimage=<path>`, `--out=<report.json>` | linux — it installs nothing and refuses to run as root: CI's dispatched `package (linux-x86_64, development)` job installs the package on its hosted Ubuntu 24.04 runner first, never a developer's host; only Ubuntu 24.04 x86_64 discharges AC-1 for the installed package; with `--appimage`, only a host that never had the legacy FUSE library discharges it; AC-3 (the load proof and D10's counterfactuals) is `pnpm package`'s own | `updater-proof`, `portable-proof` |
| [`portable-proof`](portable-proof.md) | the portable's launcher stub and its assembly (ADR-0054 P4, REQ-STARTUP-165): preparing, reusing, every damage redone, a new artifact, a race, a root that accepts no write, the built app painted through it twice, and its could-not-prepare warning on screen through the real stub | a Rust toolchain (`cargo`) | `--only=mechanism\|app`, `--skip-build` | linux, darwin — Windows is not a host of this proof: there the artifact itself is assembled from win-unpacked and launched twice by `pnpm package` (step 3′, `release/load-proof.json`), and the stub exits after starting the application where on a POSIX host it waits for it | `updater-proof`, `linux-acceptance-proof` |
| [`exit-trace-proof`](exit-trace-proof.md) | the exit trace's crash handlers in the built app (PD-MONITOR-002), the quit paths beside them, how a utility process ends on its own (R-091), a child lost or never ready (OQ-462), and a window that throws while it is drawn (R-091) | — | `--skip-build` | all hosts | `part-j-proof`, `workspace-proof` |
| [`onboarding-proof`](onboarding-proof.md) | the first-launch setup (PD-WORKSPACE-010): shown at a launch with no project, the chooser and the notice held back, the window replaced on a chosen folder, resumed after a relaunch, ended by Skip; the theme chosen in its project step, and no theme dialog after it or at any launch | — | `--skip-build` | all hosts | `workspace-proof` |

## Surfaces

| Proof | What it measures | Requires | Flags | Platforms | Neighbours |
|---|---|---|---|---|---|
| [`overview-proof`](overview-proof.md) | the Overview painted from the run and the store | — | `--skip-build` | all hosts | `transcript-proof` |
| [`transcript-proof`](transcript-proof.md) | the projection, the caches, the empty state (ADR-0045/0046), and REQ-CHAT-055's append comparison | — | `--only=<stages>`, `--skip-build` | all hosts — stage 3c needs a window a window manager does not clamp; a host that clamps the window records the stage NOT ASKED in the verdict | `rows-proof`, `chat-controls-proof`, `attachments-proof`, `questions-proof`, `overview-proof` |
| [`rows-proof`](rows-proof.md) | the one row renderer, in both of its surfaces at once | — | `--skip-build` | all hosts | `transcript-proof`, `update-depth-proof` |
| [`update-depth-proof`](update-depth-proof.md) | two children streaming long deliberations at once on the Workspace view, under the `pendingLanes` trap (live-run finding D8) | — | `--skip-build` | all hosts | `rows-proof`, `mission-proof` |
| [`composer-proof`](composer-proof.md) | the composer's chips, drafts, history recall and run header, and Stop run's own control | — | `--skip-build` | all hosts | `slash-proof`, `chat-controls-proof`, `dictation-proof`, `mode-reset-proof`, `persona-chip-proof` |
| [`mode-reset-proof`](mode-reset-proof.md) | the permission-mode chip's arming survives the run start it precedes, with and without a Settings visit (REQ-TOOLS-077/071, REQ-CONFIG-262/288) | — | `--skip-build` | all hosts | `composer-proof`, `settings-proof`, `chat-controls-proof`, `persona-chip-proof` |
| [`persona-chip-proof`](persona-chip-proof.md) | the composer's next-run chips name the configured default role at rest, so they do not jump to the running root's own persona (REQ-CHAT-006/009, REQ-CONFIG-063, REQ-MONITOR-057/058) | — | `--skip-build` | all hosts | `composer-proof`, `mode-reset-proof` |
| [`slash-proof`](slash-proof.md) | the composer's slash-command catalogue | — | `--skip-build` | all hosts | `composer-proof`, `theme-proof` |
| [`chat-controls-proof`](chat-controls-proof.md) | manual compression, the transcript clear, the prompt-file commands | — | `--skip-build` | all hosts | `transcript-proof`, `composer-proof`, `mode-reset-proof` |
| [`dictation-proof`](dictation-proof.md) | the composer's microphone: refusals, the renderer's grants, a transcript at the caret, never a submission; and the endpoint's credential field (PD-CONFIG-010) | — | `--skip-build` | all hosts | `composer-proof` |
| [`palette-proof`](palette-proof.md) | one action vocabulary reaching the screen three ways | — | `--only=<stages>[,…]`, `--skip-build` | all hosts — ADR-0048's host-input reading (`os-input.ps1`: a real Win32 click and keystrokes, and `IsWindowEnabled`) runs on win32 only; elsewhere its `results.json` states it not applicable and why, while the application's own `isEnabled` reading is still asserted | `settings-proof`, `notice-proof`, `mission-proof` |
| [`notice-proof`](notice-proof.md) | the notice store and its chain (ADR-0049), the configuration faults it raises, and the actions it reaches | — | `--only=<sections>`, `--skip-build` | all hosts | `part-j-proof`, `workspace-proof`, `palette-proof`, `config-proof`, `init-proof`, `resilience-proof` |
| [`library-proof`](library-proof.md) | the Library shell and its Prompts tab | — | `--skip-build` | all hosts | `artifacts-proof`, `retrospective-proof` |
| [`mission-proof`](mission-proof.md) | the Overview's delegation graph and agent table (the Mission view's until PD-SHELL-015), the per-agent inspector, the persona windows, and the tags and clocks they draw | — | `--skip-build` | all hosts | `part-h-proof`, `continuation-proof`, `resilience-proof`, `compression-proof`, `plan-gate-proof`, `todo-proof`, `delegation-proof`, `update-depth-proof`, `palette-proof`, `driver-proof` |
| [`git-proof`](git-proof.md) | the Git view, the worktrees, the PD-GIT-005 flow and its keyboard path, and the status strip's branch item; each launch is a scenario `--only` selects and `--list` names | — | `--list`, `--only=<scenario>[,…]`, `--skip-build` | all hosts | `checkpoint-proof`, `requirements-runs-proof`, `layout-proof` |
| [`terminal-proof`](terminal-proof.md) | the terminal grid, the pop-out window, the transcript preview (ADR-0047) | — | `--skip-tests` | all hosts — its live section spells the size probe, the motion command and the flood in the shell its harness reports (REQ-TOOLS-104) | `terminal-stream-proof`, `sandbox-proof`, `live-run` |
| [`improvements-proof`](improvements-proof.md) | the reviewed-improvement lifecycle end to end | — | `--skip-build` | all hosts | `retrospective-proof` |
| [`retrospective-proof`](retrospective-proof.md) | the retrospective pass, driven from its surfaces against the built app (PD-LIBRARY-002), and the post-run analysis beside it | — | `--skip-build` | all hosts | `improvements-proof`, `library-proof`, `artifacts-proof` |
| [`theme-proof`](theme-proof.md) | the themes and scales, rendered — plus counterfactuals that must stay red | — | `--theme=<name>`, `--scale=<n>`, `--counterfactual=<name>`, `--output=<dir>`, `--skip-build` | all hosts | `slash-proof`, `layout-proof`, `ui-audit` |
| [`layout-proof`](layout-proof.md) | the Workspace view's grid, measured at the sizes the specification names | — | `--skip-build` | all hosts | `theme-proof`, `git-proof` |

## Requirements

| Proof | What it measures | Requires | Flags | Platforms | Neighbours |
|---|---|---|---|---|---|
| [`requirements-proof`](requirements-proof.md) | the delivery store and the board (ADR-0041) | — | `--skip-build` | all hosts | `requirements-runs-proof`, `traceability-proof`, `directive-proof` |
| [`requirements-runs-proof`](requirements-runs-proof.md) | runs started from the board, against a real scratch repository | — | — | all hosts | `requirements-proof`, `git-proof` |
| [`traceability-proof`](traceability-proof.md) | the traceability engine, including spike 7's scale store (ADR-0040) | — | `--skip-build` | all hosts | `requirements-proof`, `directive-proof` |

## The record itself

| Proof | What it measures | Requires | Flags | Platforms | Neighbours |
|---|---|---|---|---|---|
| [`directive-proof`](directive-proof.md) | that a directive's precedence over a requirement is machine-checked, not asserted in prose | — | — | all hosts | `requirements-proof`, `traceability-proof` |

## Whole product

| Proof | What it measures | Requires | Flags | Platforms | Neighbours |
|---|---|---|---|---|---|
| [`slice-proof`](slice-proof.md) | sign-in through the product and one run on a real model, on live-run's terms (R-068) | a registered endpoint with a stored key | `--endpoint=<name>`, `--paste-key`, `--from=<scenario>`, `--resume`, `--skip-build` | all hosts | `live-run` |
| [`acp-proof`](acp-proof.md) | the ACP server mode (PD-MCP-006, ADR-0069) in the built app, driven by the official ACP client through `rotaris --acp` bridges: four worktree sessions and the fifth refused, isolation, a streamed turn whose approval the client answers, cancel, a gone client's approval answered in the desktop dialog, load and resume, stdout carrying only JSON-RPC | — | `--skip-build` | all hosts — A host whose kernel refuses Electron's namespace sandbox cannot run it (the defect note on preflight); CI's Linux runner can. The Windows bridge is unmeasured: the portable's launcher stub cannot carry a client's standard streams; macOS has no build to run it against (IC-3) | `driver-proof`, `approvals-proof` |
| [`driver-proof`](driver-proof.md) | the driver seam `pnpm app:drive` depends on, the web-contents guard refusing a page's navigation and window, and the command boundary answering a malformed, an oversized and a throwing command as values (R-091) | — | `--skip-build` | all hosts | `part-j-proof`, `mission-proof`, `acp-proof` |
| [`ui-audit`](ui-audit.md) | what the browser built at every size | — | `--sizes=<w×h,…>`, `--views=<n\|id,…>`, `--theme=<name>`, `--output=<dir>`, `--discard-critique`, `--no-overlays`, `--skip-build` | all hosts | `ui-review`, `theme-proof` |
| [`ui-review`](ui-review.md) | the deterministic pack a report-only critic reads | — | `--iteration=<n>`, `--reshoot`, `--validate=<path>` | all hosts | `ui-audit` |
| [`live-run`](live-run.md) | the built product against a real endpoint and a real key — money; never automatic against a metered endpoint | code-intelligence bundle; a registered endpoint with a stored key | `--confirm`, `--help`, `--endpoint=<name>`, `--model=<id>`, `--no-discover-model`, `--base-url=<url>`, `--only=<scenario>[,…]`, `--budget=<usd>`, `--max-tokens=<n>`, `--max-iterations=<n>`, `--duress-fixture=<path>`, `--keep-runs=<n>`, `--session-log-level=<lvl>`, `--app-log-level=<lvl>`, `--no-record-traffic`, `--gui`, `--keep`, `--skip-build`, `--add-endpoint`, `--endpoints`, `--set-default=<name>`, `--set-key`, `--forget-key`, `--remove-endpoint=<name>`, `--name=<name>`, `--label=<text>`, `--context=<tokens>`, `--in-price=<usd>`, `--out-price=<usd>`, `--unmetered`, `--default` | all hosts | `slice-proof`, `code-intel-proof`, `edits-proof`, `terminal-proof` |

